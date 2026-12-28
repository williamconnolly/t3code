# Guest links

Share a live thread with anyone who has the link. Guests can watch from their browsers without an account.

## Prerequisites and sharing

- Enable **Settings → Labs → Guest links** on the host machine (turning it off pauses all active guest links on that machine).
- Link the host to [T3 Connect](./remote-access.md) and keep it online while the guest uses the link.

1. Open the thread's menu (or command palette / mobile long-press) and choose **Share with guests**.
2. Copy the link and send it to your group. Each guest enters a name when they join. Everyone can use the same link and watch at the same time for seven days.

Choose **Stop sharing** in the thread anytime to revoke immediately. To see every thread a machine shares, open **Settings → Sharing & access** and pick the machine (on mobile: **Settings → Environments**, then the machine). **Shared threads** lists each link that has not expired, used or not, with its own **Stop sharing**. Archiving the thread, generating a new link, or unlinking T3 Connect also ends the link.

## What guests can see

- **Visible**: Thread messages, files, agent replies, images, reasoning, plans, questions, and command output. Anything the agent printed is visible—only share threads you're comfortable exposing.
- **Restricted**: No diffs, file browser, model switching, forking, reverting, or answering approvals/questions.
- **Message requests**: Guests can suggest a message and include files. Each request shows the guest's name to the owner, who can **Send** it to the agent or **Dismiss** it. Guests can see their own requests, and approved messages appear in the shared thread. Existing view-only links keep their original access.
- **Trust a browser**: On a reusable link created by a host that supports browser trust, choose **Send and trust this browser** on a guest’s first request in the web or desktop app. That browser can then send text directly until the link expires or you choose **Stop sharing**. Files still require approval. The thread’s agent and tool permissions apply to every message.
