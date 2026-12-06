# Test reels for the browser copy

`dummy-project.reel.json` is the Dummy project reel. It has five clips, a transcript, a take and two cuts, and it's used to review the interface. Its videos and audio are in `media/`, made small for the repo; the four 79 s videos are copies of the same file.

`npm run dev:web` lists every `*.reel.json` here on the Open a reel page with a Test pill. They're opened through a second engine on the test folder (`~/Library/Application Support/Reel Editor Web/projects`), so they never go on your real projects list. The Electron app doesn't show them.

The reel's paths to its media are absolute. On another Mac, open it and use find_source or relink_source to point it at `media/` again.
