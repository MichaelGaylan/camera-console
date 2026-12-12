# Releases and updates

## How a release goes out

1. Bump `VERSION` and `BUILD` in `server/brand.js` (and add a `NEWS` line), and merge to `main`.
2. GitHub Actions (`.github/workflows/windows-installer.yml`) builds `CameraConsole-Setup-<version>.exe`, tests installing, upgrading, **updating from inside the console**, and uninstalling, then publishes:
   - a release in this private repository, and
   - the same setup file plus a `.sha256` checksum file in the **public downloads-only repository** named by `UPDATE_REPO` in `server/brand.js` (`MichaelGaylan/camera-console-releases`). Only setup files go there, never source code.
3. If the signing secrets are set ([SIGNING.md](SIGNING.md)), the setup file is signed before it is tested and published.
4. Every console checks that repository's latest release every 6 hours, shows **Update available**, and installs it with one click or overnight (Settings → Updates).

The camera computer reads the downloads repository without any password, which is why it is public and holds nothing else.

## One-time setup (CAM-076)

Both steps are done on github.com while signed in as MichaelGaylan.

**1. Create the downloads repository**

1. Open <https://github.com/new>.
2. **Repository name:** `camera-console-releases`.
3. **Description:** `Camera Console setup downloads`.
4. Choose **Public**.
5. Tick **Add a README file**.
6. Click **Create repository**.

**2. Let the build publish there**

1. Open <https://github.com/settings/personal-access-tokens/new>.
2. **Token name:** `camera-console releases`. **Expiration:** pick **Custom** and a date a year ahead (GitHub sends an email before it runs out).
3. **Repository access:** choose **Only select repositories**, then pick **MichaelGaylan/camera-console-releases**.
4. **Permissions → Repository permissions → Contents:** choose **Read and write**.
5. Click **Generate token**, then click the copy button next to the token (it starts with `github_pat_`).
6. Open <https://github.com/MichaelGaylan/camera-console/settings/secrets/actions/new>.
7. **Name:** `RELEASES_TOKEN`. **Secret:** paste the token. Click **Add secret**.

If the token is missing or expired, the build still passes and the release still appears in this repository, but the step **Publish to the downloads repository** shows a yellow warning and the consoles won't see the update. After fixing the token, open [Actions → Windows installer](https://github.com/MichaelGaylan/camera-console/actions/workflows/windows-installer.yml), click **Run workflow**, then **Run workflow** on `main`.

## How the console installs an update

`server/updates.js`: it reads `https://api.github.com/repos/<UPDATE_REPO>/releases/latest`, takes the asset named `<App>-Setup-<version>.exe` (only from GitHub's download hosts, over HTTPS), downloads it into `data\updates`, and checks its SHA-256 against GitHub's asset digest or the `.sha256` file. A file that doesn't match is deleted. It then creates a one-time Task Scheduler task (as SYSTEM) that runs the setup silently, because the setup stops the service, and Windows would stop anything the service started itself. The task deletes itself when setup finishes. After the restart, the console logs whether the new version is running.
