# Re-record after the first take. Do not commit site-check.gif from that take.
# From the repo root: vhs docs/showcase/site-check.tape
# Hide still runs in the same terminal. Clear before Show, or the setup line stays on screen.
# asciinema alternative: asciinema rec docs/showcase/site-check.cast

Output docs/showcase/site-check.gif

Set Shell bash
Set FontSize 22
Set Width 1200
Set Height 720
Set Padding 20
Set Framerate 12
Set Theme "Catppuccin Mocha"

Hide
Type "node scripts/examples.mjs --serve > /tmp/demo-site.log 2>&1 &"
Enter
Sleep 1s
Type "clear"
Enter
Show

Type "claude --permission-mode bypassPermissions --plugin-dir ."
Sleep 400ms
Enter
Sleep 4s
Type "/site-check http://127.0.0.1:4179"
Sleep 300ms
Enter
Sleep 90s
