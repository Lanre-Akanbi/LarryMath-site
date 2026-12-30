JAMIU'S MATHS ROOM - setup

PUT IT ONLINE (it needs an https:// address)
1. Unzip this folder.
2. Upload the whole folder to a static web host. Netlify (drag-and-drop deploy),
   Cloudflare Pages or GitHub Pages are options. Check their current free-plan terms.
3. Open your new address, choose Teach, Start class, and allow mic/camera.
4. Copy the invite link FROM THE ONLINE SITE and send it to students.

TEST FIRST
Join from a phone on mobile data while you teach from your laptop. Check sound both
ways, camera, screen share, drawing and a file. Then try a few more devices on the
networks your students will use.

PERSONALISE
Edit config.js (site name, your name, contact email, resource links).
Edit course outlines and policy pages in index.html.

LIMITS
- Your tab must stay open. Reloading it ends the connections; students rejoin with
  the same link. The board, chat and files are not saved, so save what you need.
- Your computer and upload speed carry the whole class. The code caps it at 30
  students, but that number has not been load-tested. Start with 4-5 and increase.
- Students hear everyone. They see you or your screen. You see their cameras.
- Teacher screen sharing generally needs a laptop or desktop.
- The free public PeerJS service has no guarantee of uptime. Some school networks
  block calls. For reliability, add your own TURN server in config.js (PEER_OPTIONS).
- No accounts, recording, homework grading, gradebook or payments.
- Anyone visiting the site can start a separate class of their own; they cannot
  enter yours without your link and your approval.
- Anyone with your link can ask to join under any name. Check before admitting.

BEFORE USING WITH CHILDREN
Get school approval and parent consent as your rules require, and have the
Safety, Privacy and Terms starter pages reviewed.
