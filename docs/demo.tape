# Records docs/demo.mp4 + docs/demo.gif from one live run: vhs docs/demo.tape
# Uses the real API (about 8 calls). Needs a filled-in .env. The note is a dummy value.
Output docs/demo.mp4
Output docs/demo.gif
Set Shell bash
Set Width 1280
Set Height 720
Set FontSize 20
Set Theme "Dracula"
Set WindowBar Colorful
Set Padding 20
Set TypingSpeed 25ms

Hide
Type "export PS1='andrei ~ ' && clear" Enter
Show

Type "# burn-note: send a password as a link that works once, backed by a 1Claw vault share" Enter
Sleep 1s
Type "echo 'db-pass: correct-horse-battery' | npm run -s burn-note -- send --ttl 1h | tee /tmp/bn.out" Enter
Wait@30s
Sleep 3s
Hide
Type "ID=$(grep -o 'open [0-9a-f-]*' /tmp/bn.out | cut -d' ' -f2)" Enter
Show

Type "clear" Enter
Type "# The recipient opens it: 1Claw serves the value and counts the view." Enter
Type "npm run -s burn-note -- open $ID" Enter
Wait@30s
Sleep 3s

Type "# Opened again: 1Claw itself refuses, the limit is enforced server side." Enter
Type "npm run -s burn-note -- open $ID" Enter
Wait@30s
Sleep 4s

Type "# The owner sees it as burned." Enter
Type "npm run -s burn-note -- list | grep $ID" Enter
Wait@30s
Sleep 5s
