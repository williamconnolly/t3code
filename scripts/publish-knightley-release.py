"""Publish verified Knightley downloads, the Homebrew cask, then the stable feed."""

import base64
import hashlib
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

PUBLIC = "https://willc.sh/releases/t3code-knightley"
BUCKET = "gs://third-pad-481116-p2-cli-installers/releases/t3code-knightley"
FEED = "updates/latest-mac.yml"
TAP_CASK = "repos/williamconnolly/homebrew-tap/contents/Casks/t3code-knightley.rb"


def version_key(version):
    if not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version):
        raise ValueError(f"Invalid release version: {version!r}")
    return tuple(map(int, version.split(".")))


def hash_stream(source, algorithm):
    digest = hashlib.new(algorithm)
    for chunk in iter(lambda: source.read(1024 * 1024), b""):
        digest.update(chunk)
    return digest


def checked_output(*args):
    return subprocess.check_output(args, text=True)


def matched_value(pattern, text):
    values = re.findall(pattern, text, flags=re.MULTILINE)
    if len(values) != 1:
        raise ValueError(f"Expected one match for {pattern!r}")
    return values[0]


def upload(path, object_path, generation, content_type, cache_control):
    subprocess.run(
        [
            "gcloud", "storage", "cp",
            f"--if-generation-match={generation}",
            f"--content-type={content_type}",
            f"--cache-control={cache_control}",
            str(path), f"{BUCKET}/{object_path}",
        ],
        check=True,
        env={**os.environ, "CLOUDSDK_STORAGE_PARALLEL_COMPOSITE_UPLOAD_ENABLED": "false"},
    )


def public_digest(object_path):
    try:
        with urllib.request.urlopen(f"{PUBLIC}/{object_path}", timeout=120) as downloaded:
            return hash_stream(downloaded, "sha256").hexdigest()
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        return None


def publish_immutable(path, version, content_type):
    with path.open("rb") as source:
        expected = hash_stream(source, "sha256").hexdigest()
    object_path = f"{version}/{path.name}"
    published = public_digest(object_path)
    if published is None:
        upload(path, object_path, "0", content_type, "public, max-age=31536000, immutable")
        published = public_digest(object_path)
    if published != expected:
        raise ValueError(f"Published bytes differ for {object_path}")
    return expected


def read_feed():
    metadata = json.loads(checked_output("gcloud", "storage", "objects", "describe",
                                         f"{BUCKET}/{FEED}", "--format=json"))
    with urllib.request.urlopen(f"{PUBLIC}/{FEED}?generation={metadata['generation']}",
                                timeout=60) as feed:
        text = feed.read().decode()
    return matched_value(r"^version: ([0-9.]+)$", text), str(metadata["generation"])


def main():
    if not os.environ.get("GH_TOKEN"):
        raise SystemExit("Missing a Homebrew tap publishing token")

    version = os.environ["KNIGHTLEY_VERSION"]
    release_version = version_key(version)
    artifacts = Path(os.environ["RUNNER_TEMP"]) / "knightley-release"
    base = f"t3code-knightley-{version}-arm64"
    dmg = artifacts / f"{base}.dmg"
    archive = artifacts / f"{base}.zip"

    feed_version, generation = read_feed()
    tap = json.loads(checked_output("gh", "api", f"{TAP_CASK}?ref=main"))
    cask = base64.b64decode(tap["content"]).decode()
    cask_version = matched_value(r'^  version "([0-9.]+)"$', cask)
    if release_version < max(version_key(feed_version), version_key(cask_version)):
        raise SystemExit(f"Refusing to move the feed or tap backwards to {version}")

    with archive.open("rb") as source:
        archive_sha512 = base64.b64encode(hash_stream(source, "sha512").digest()).decode()
    for path, content_type in [(dmg, "application/x-apple-diskimage"), (archive, "application/zip")]:
        checksum = publish_immutable(path, version, content_type)
        checksum_file = artifacts / f"{path.name}.sha256"
        checksum_file.write_text(f"{checksum}  {path.name}\n")
        publish_immutable(checksum_file, version, "text/plain; charset=utf-8")
        if path == dmg:
            dmg_sha256 = checksum

    if cask_version != version:
        updated_cask = re.sub(r'^  version "[0-9.]+"$', f'  version "{version}"', cask,
                              flags=re.MULTILINE)
        matched_value(r'^  sha256 "([a-f0-9]{64})"$', updated_cask)
        updated_cask = re.sub(r'^  sha256 "[a-f0-9]{64}"$', f'  sha256 "{dmg_sha256}"',
                              updated_cask, flags=re.MULTILINE)
        subprocess.run(
            ["gh", "api", "--method", "PUT", TAP_CASK, "--input", "-"],
            input=json.dumps({
                "message": f"Release T3 Code (Knightley) {version}",
                "content": base64.b64encode(updated_cask.encode()).decode(),
                "sha": tap["sha"],
                "branch": "main",
            }),
            text=True,
            stdout=subprocess.DEVNULL,
            check=True,
        )
    elif matched_value(r'^  sha256 "([a-f0-9]{64})"$', cask) != dmg_sha256:
        raise ValueError("The current Homebrew cask has a different checksum")

    live_tap = json.loads(checked_output("gh", "api", f"{TAP_CASK}?ref=main"))
    live_cask = base64.b64decode(live_tap["content"]).decode()
    if (matched_value(r'^  version "([0-9.]+)"$', live_cask) != version or
            matched_value(r'^  sha256 "([a-f0-9]{64})"$', live_cask) != dmg_sha256):
        raise ValueError("The public Homebrew recipe did not update to the expected release")

    update_path = f"../{version}/{archive.name}"
    if feed_version != version:
        manifest = artifacts / "latest-mac.yml"
        manifest.write_text(
            f"version: {version}\n"
            f"files:\n  - url: {update_path}\n"
            f"    sha512: {archive_sha512}\n    size: {archive.stat().st_size}\n"
            f"path: {update_path}\nsha512: {archive_sha512}\n"
        )
        upload(manifest, FEED, generation, "application/yaml; charset=utf-8",
               "no-cache, max-age=0, must-revalidate")
    with urllib.request.urlopen(f"{PUBLIC}/{FEED}", timeout=60) as feed:
        published_feed = feed.read().decode()
    if (matched_value(r"^version: ([0-9.]+)$", published_feed) != version or
            matched_value(r"^path: (.+)$", published_feed) != update_path or
            matched_value(r"^sha512: (.+)$", published_feed) != archive_sha512):
        raise ValueError("The public feed does not match the verified release")

    print(f"Published Knightley {version}: {PUBLIC}/{version}/{dmg.name}")


if __name__ == "__main__":
    main()
