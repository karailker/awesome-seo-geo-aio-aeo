# Record the README GIF yourself. Do not commit a stand-in.
# From the repo root: vhs docs/showcase/site-check.tape
# The hidden setup serves the demo fixture on 127.0.0.1:4179, with the sitemap host filled in.
# asciinema alternative: asciinema rec docs/showcase/site-check.cast
# then run the same visible commands.

Output site-check.gif
Set Shell bash
Set FontSize 18
Set Width 1100
Set Height 640
Set Padding 16
Set Theme "Catppuccin Mocha"

Hide
Type "node scripts/examples.mjs --serve > /tmp/demo-site.log 2>&1 &"
Enter
Sleep 1s
Show

Type "claude --plugin-dir ."
Sleep 400ms
Enter
Sleep 3s
Type "/site-check http://127.0.0.1:4179"
Sleep 300ms
Enter
Sleep 50s
