# Confession Hub

Anonymous confessions with moderation. No accounts for visitors. No packages to install.

## Run it on your computer
Needs Node.js 22.13 or newer.

    node seed.js                                 # optional sample posts, labelled "Sample"
    ADMIN_PASSWORD="a-long-password-here" node server.js

Open http://localhost:3000. Moderate at http://localhost:3000/admin.

Windows PowerShell:

    $env:ADMIN_PASSWORD="a-long-password-here"; node server.js

Run the tests with `npm test`.

## Put it online
Use a host that runs Node or Docker **and gives you a persistent disk** (a VPS, or Render, Railway or Fly.io with a volume). Without one, posts are erased on redeploy. Static and serverless hosting will not work.

Set these environment variables:

| Variable | Value |
|---|---|
| `ADMIN_PASSWORD` | 10+ characters, unique |
| `BASE_URL` | your public address, e.g. `https://example.com` (used for SEO and sharing) |
| `DATA_DIR` | the folder on the persistent disk |
| `TRUST_PROXY` | `1` behind your host's proxy (nearly always). Without it all visitors share one rate limit and one report |

The server does not read `.env` files by itself. Set the variables in your host's dashboard, or run `node --env-file=.env server.js`.
Serve it over HTTPS only. Back up the data folder regularly.

## Before launch
- Add your samples or real posts, then run `node seed.js --remove` when you no longer need the samples.
- Check `/admin` at least daily. Nothing appears until approved. Posts flagged "possible crisis" or involving a minor are listed first.
- Publish a contact address on the rules page (`src/views.js`, `guidelinesPage`) for takedown requests.
- Have someone check the data protection and age rules that apply to you.
- Turn off or shorten IP logging at your host if you can.

## Limits
- The automatic filter is a set of English-language rules in `src/moderation.js`. It misses things, including most names and Pidgin or other languages. Your review is the real safeguard.
- Rate limits are held in memory, so run a single server instance.
- TikTok has no web share link; the button creates an image to upload.
