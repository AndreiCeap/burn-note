# Records docs/demo.mp4 + docs/demo.gif from one live run: vhs docs/demo.tape
# Uses the real API (about 8 calls). Needs a filled-in .env. The note is a dummy value.
Output docs/demo.mp4
Output docs/demo.gif
Set Shell bash
Set Width 1280
Set Height 720
Set FontSize 20
Set Theme "TokyoNight"
Set WindowBar ColorfulRight
Set Padding 20
Set TypingSpeed 25ms

Hide
Type "export PS1='[andrei]> ' && clear" Enter
Show

Type "# THREAT: a password pasted in chat lives forever. DEFENSE: burn-note, a 1-view 1Claw share" Enter
Sleep 1s
Type "echo 'db-pass: correct-horse-battery' | npm run -s burn-note -- send --ttl 1h | tee /tmp/bn.out" Enter
Wait@30s
Sleep 3s
Hide
Type "ID=$(grep -o 'open [0-9a-f-]*' /tmp/bn.out | cut -d' ' -f2)" Enter
Show

Type "clear" Enter
Type "# RESULT: the recipient opens it once. 1Claw counts the view." Enter
Type "npm run -s burn-note -- open $ID" Enter
Wait@30s
Sleep 3s

Type "# THREAT: someone replays the link later. 1Claw refuses, server side." Enter
Type "npm run -s burn-note -- open $ID" Enter
Wait@30s
Sleep 4s

Type "# RESULT: the owner sees it burned." Enter
Type "npm run -s burn-note -- list | grep $ID" Enter
Wait@30s
Sleep 5s
