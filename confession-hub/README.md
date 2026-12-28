# Confession Hub

Anonymous confessions published immediately, with no moderator queue. No accounts for visitors. No packages to install.

## Run it on your computer
Needs Node.js 22.13 or newer.

    node seed.js                                 # optional sample posts, labelled "Sample"
    node server.js

Open http://localhost:3000. Posts and comments publish immediately; there is no admin or moderation page. Authors can delete their own confessions from the browser that submitted them.

Windows PowerShell:

    node server.js

Run the tests with `npm test`.

## Put it online
Use a host that runs Node or Docker **and gives you a persistent disk** (a VPS, or Render, Railway or Fly.io with a volume). Without one, posts are erased on redeploy. Static and serverless hosting will not work.

On Render, attach a persistent disk to the web service and use `/var/data` as its mount path. Set `DATA_DIR=/var/data` in the service environment. The mount path and `DATA_DIR` must match exactly; otherwise SQLite writes to the temporary container filesystem and posts can disappear on redeploy or restart.

Set these environment variables:

| Variable | Value |
|---|---|
| `BASE_URL` | your public address, e.g. `https://example.com` (used for SEO and sharing) |
| `DATA_DIR` | `/var/data` when the Render disk is mounted at `/var/data` |
| `TRUST_PROXY` | `1` behind your host's proxy (nearly always). Without it all visitors share one rate limit |

The server does not read `.env` files by itself. Set the variables in your host's dashboard, or run `node --env-file=.env server.js`.
Serve it over HTTPS only. Back up the data folder regularly. The app stores both the SQLite database and its reaction-signing secret in `DATA_DIR`.

## Before launch
- Add your samples or real posts, then run `node seed.js --remove` when you no longer need the samples.
- All valid-length confessions and comments publish immediately. There is no content filter, report system, moderator, or admin queue. Rate limits and input escaping remain enabled.
- Confession authors receive a private random deletion token, saved in that browser. The token is stored as an HMAC in the database; only the browser holding it can delete the confession. Clearing browser data or changing devices loses that ability. Deleting a confession also deletes its comments and reactions.
- Publish a contact address on the rules page (`src/views.js`, `guidelinesPage`) for takedown requests.
- Have someone check the data protection and age rules that apply to you.
- Turn off or shorten IP logging at your host if you can.

## Limits
- There is no content moderation. Public posts may include harmful, identifying, abusive, or spam content; use this setup only if you accept that risk.
- Rate limits are held in memory, so run a single server instance.
- TikTok has no web share link; the button creates an image to upload.
