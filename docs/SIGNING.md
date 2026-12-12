# Code signing the setup program (CAM-021)

Signing puts your verified name on `CameraConsole-Setup-<version>.exe`. Windows then shows **Publisher: your name** instead of **Unknown publisher**, and every signed release builds up "reputation" with Windows SmartScreen under that name, so the blue **Windows protected your PC** box goes away after a while and stays away for later versions.

The build is already set up for it. Until the six secrets in Part 6 are added, the build simply makes an unsigned setup program, as before.

## Which certificate, and why

| Option | Cost | Notes |
|---|---|---|
| **Azure Artifact Signing** (Microsoft, formerly Trusted Signing), Basic plan | about **$9.99 a month** (5,000 signatures) | Individual developers in the **USA or Canada**. No USB key. Works straight from GitHub Actions. Microsoft checks your ID on your phone. **Recommended.** |
| OV certificate from a certificate company (SSL.com, Sectigo, DigiCert) | about $150–300 a year, plus a cloud-signing fee for builds on GitHub | Same SmartScreen result as Artifact Signing. Since 2023 the key must live on a USB token or the company's cloud service. |
| EV certificate | $400+ a year | No longer skips SmartScreen (Microsoft stopped that in 2024), so not worth the extra. |

No option makes the warning vanish on day one: a new signature has to earn reputation as people download it. Signing is what lets it earn it.

Sources: [Microsoft: code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options), [Artifact Signing quickstart](https://learn.microsoft.com/azure/artifact-signing/quickstart), [Artifact Signing pricing](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/), [GitHub Action](https://github.com/Azure/artifact-signing-action).

### The name on the certificate

As an individual, the certificate shows **your legal name** (as on your driver's license), not the app's name. So the app name not being picked yet (CAM-007) doesn't hold this up, and renaming the app later doesn't change the signature.

If you later sell through a company (an LLC), that company would need its own check (it asks for things like a DUNS number and a website), and the publisher name would change to the company. Windows treats a new publisher name as new, so reputation starts again. That's fine; just know it.

## What you do (all clicks, no PowerShell)

Billing starts as soon as the signing account is made in Part 3, even while Microsoft checks your ID.

### Part 1. An Azure account (pay as you go, as an Individual)

1. Open <https://azure.microsoft.com/en-us/pricing/purchase-options/pay-as-you-go> and click **Pay as you go**. (Not the free trial: Artifact Signing needs a pay-as-you-go subscription.)
2. Sign in with your Microsoft account (or make one).
3. When it asks about the account, choose **Individual**. Type your **legal name and home address exactly as on your driver's license**. Microsoft compares them with your ID later, and a mismatch fails the check.
4. Add your card and finish.

### Part 2. Turn on code signing for your subscription

1. Open <https://portal.azure.com>.
2. In the search box at the top, type **Subscriptions** and click it.
3. Click your subscription (usually **Pay-As-You-Go** or **Azure subscription 1**).
4. In the left menu, under **Settings**, click **Resource providers**.
5. In the filter box, type **CodeSigning**. Click **Microsoft.CodeSigning**, then **Register** at the top. After a minute it says **Registered**.

### Part 3. Make the signing account

1. In the top search box, type **Artifact Signing Accounts** and click it. Click **+ Create**.
2. **Subscription:** yours. **Resource group:** click **Create new**, type `camera-signing`, click **OK**.
3. **Account name:** something like `gaylansigning` (letters and numbers only, must be unique). **Write it down: this is SIGNING_ACCOUNT.**
4. **Region:** **East US**. (East US's address is `https://eus.codesigning.azure.net/`. **Write it down: this is SIGNING_ENDPOINT.**)
5. **Pricing tier:** **Basic**.
6. Click **Review + create**, then **Create**. When it says it's done, click **Go to resource**.

### Part 4. Prove who you are (Microsoft checks your ID)

1. On the signing account, in the left menu click **Access control (IAM)**, then **+ Add**, then **Add role assignment**.
2. In the search box, type **Artifact Signing Identity Verifier**, click it, click **Next**.
3. Click **+ Select members**, pick yourself, click **Select**, then **Review + assign** twice.
4. In the left menu, under **Objects**, click **Identity validations**.
5. Choose the **Individual Developer** tab, click **+ New identity**, then **Public**.
6. Fill in your legal name, email and address (same as Part 1), and click **Create**.
7. The status changes to **Action Required**, and an email arrives. Open its link on your phone: take a photo of your driver's license and a selfie (the check is run by AU10TIX for Microsoft).
8. Wait for the status to say **Completed**. Microsoft says this takes 1 to 30 business days; often it's a day or two. You get an email.

### Part 5. Make the certificate profile (after Part 4 says Completed)

1. On the signing account, under **Objects**, click **Certificate profiles**, then **+ Create**, then **Public Trust**.
2. **Certificate profile name:** `cameraconsole`. **Write it down: this is SIGNING_PROFILE.**
3. **Verified CN and O:** pick your identity from Part 4. Leave street address and postal code unticked (they'd be shown to everyone who looks at the signature).
4. Click **Create**.

### Part 6. Let GitHub sign for you

The build needs a "robot" login that may only sign.

1. In the top search box, type **App registrations** and click it. Click **+ New registration**.
2. **Name:** `camera-console-github`. Leave **Single tenant** chosen. Click **Register**.
3. On the page that opens, copy **Application (client) ID** (this is **AZURE_CLIENT_ID**) and **Directory (tenant) ID** (this is **AZURE_TENANT_ID**).
4. In the left menu, click **Certificates & secrets**, then **+ New client secret**. **Description:** `github`. **Expires:** **24 months**. Click **Add**.
5. Copy the **Value** right away (not the Secret ID). It's only shown once. This is **AZURE_CLIENT_SECRET**.
6. Go back to your signing account (search **Artifact Signing Accounts**, click it). Click **Access control (IAM)**, **+ Add**, **Add role assignment**.
7. Search **Artifact Signing Certificate Profile Signer**, click it, click **Next**.
8. Click **+ Select members**, type `camera-console-github`, click it, click **Select**, then **Review + assign** twice.

Now put the six values into GitHub:

1. Open <https://github.com/MichaelGaylan/camera-console/settings/secrets/actions>.
2. For each line below, click **New repository secret**, type the **Name** exactly as shown, paste the value into **Secret**, and click **Add secret**:

| Name | Value |
|---|---|
| `AZURE_TENANT_ID` | Directory (tenant) ID from Part 6 step 3 |
| `AZURE_CLIENT_ID` | Application (client) ID from Part 6 step 3 |
| `AZURE_CLIENT_SECRET` | the secret Value from Part 6 step 5 |
| `SIGNING_ENDPOINT` | `https://eus.codesigning.azure.net/` (or your region's address) |
| `SIGNING_ACCOUNT` | the account name from Part 3 |
| `SIGNING_PROFILE` | `cameraconsole` (the profile name from Part 5) |

### Part 7. Check it works

1. Open <https://github.com/MichaelGaylan/camera-console/actions/workflows/windows-installer.yml>.
2. Click **Run workflow** (right side), leave **main**, click the green **Run workflow**.
3. After about 15 minutes, click the run. The **Check signature** step says **Signed by** and your name. If it's red, tell Claude what the step says.

From then on every release is signed by itself. Its release notes say **Signed by** your name.

## Things to remember

- The client secret runs out after 24 months. Azure emails before then; make a new one (Part 6 steps 4–5) and replace `AZURE_CLIENT_SECRET` in GitHub.
- Artifact Signing certificates last only 3 days and renew by themselves. Each signature is timestamped, so signed setup files keep working after that. The build checks the timestamp is there.
- To stop paying, delete the signing account (or its resource group `camera-signing`) in the Azure portal. Releases already signed stay signed.
- Only the setup program is signed. It's the only file people download, so it's the one SmartScreen checks; Camera Finder and everything else is installed from inside it.

## How the build does it (for Claude)

`.github/workflows/windows-installer.yml`: the job sets `SIGN=yes` only when `AZURE_CLIENT_SECRET` and `SIGNING_ACCOUNT` exist. Then `azure/artifact-signing-action@v2` signs `build/out/*-Setup-*.exe` (SHA-256, Microsoft timestamp) after it's built and before it's test-installed, and **Check signature** fails the build if the signature isn't valid or has no timestamp. The checksum (`.sha256`) is made after signing, so the console's update check matches the signed file. Release notes say who signed it.
