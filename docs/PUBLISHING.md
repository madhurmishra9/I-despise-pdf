# Publishing guide

Publishing has to happen through **your own** developer accounts. Each store requires the account holder's identity, payment and agreement to its terms.

| | Google Play | Apple App Store |
|---|---|---|
| Account | [Play Console](https://play.google.com/console), one-time US$25 | [Apple Developer Program](https://developer.apple.com/programs/), US$99/year |
| Build machine | any (CI provided) | macOS with Xcode (CI provided: `macos-latest`) |
| Extra requirement | New personal accounts must run a closed test with at least 12 testers for 14 days before production access | App Review (usually 1–3 days) |

## 0. Before the first release

- [ ] Confirm you have the right to use the "I-despise-pdf" name and branding. Store reviewers reject apps that appear to impersonate another product.
- [ ] Host the privacy policy at a public URL. Enabling GitHub Pages for the `docs/` folder publishes `docs/privacy.html` at `https://<user>.github.io/<repo>/privacy.html`.
- [ ] Optional: change the bundle ID `io.github.madhurmishra9.idespisepdf` (in `capacitor.config.ts`, `android/app/build.gradle` and the Xcode project). It cannot be changed after the first upload.

## 1. Android (I-despise-pdf)

### Create the upload key (once; keep it safe forever)

```bash
keytool -genkeypair -v -keystore release.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.jks > release.jks.b64   # macOS: base64 -i release.jks
```

Add these GitHub repository secrets (Settings › Secrets and variables › Actions):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | contents of `release.jks.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | key password |

Push to `main`. The **Android** workflow then builds a signed `app-release.aab`, which you can download from the run's artifacts. Enroll in **Play App Signing** when you upload it; Google then holds the real app-signing key.

Local alternative: create `android/keystore.properties` (git-ignored) containing those four keys, with `ANDROID_KEYSTORE_PATH=/abs/path/release.jks`, then run `cd android && ./gradlew bundleRelease`.

### Play Console steps

1. Create app › name **I-despise-pdf** › App › Free.
2. Fill **App content**: privacy policy URL, ads (No), app access (no login), content rating, target audience, data safety. All answers are in `docs/STORE_LISTING.md`.
3. Fill the **Main store listing** with the text from `docs/STORE_LISTING.md`, plus the icon and screenshots.
4. Testing › Closed testing › upload the `.aab`, add 12+ testers, run for 14 days (new personal accounts only).
5. Production › Create release › upload the `.aab` › roll out.

Technical requirements already met: target SDK 37 (Android 17), 64-bit only (no native libraries), no cleartext traffic, backups disabled, no ad ID, minified release build.

## 2. iOS (I-despise-pdf)

### One-time setup

1. In [Certificates, IDs & Profiles](https://developer.apple.com/account/resources/identifiers/list), register the App ID `io.github.madhurmishra9.idespisepdf` with no extra capabilities.
2. In [App Store Connect](https://appstoreconnect.apple.com), go to My Apps › + › New App › name **I-despise-pdf**, bundle ID `io.github.madhurmishra9.idespisepdf`, SKU `I-despise-pdf`.
3. Go to Users and Access › Integrations › App Store Connect API › generate a key with the **Admin** role. Admin is needed for cloud signing. Download the `.p8` file.
4. Add these GitHub secrets:

| Secret | Value |
|---|---|
| `APP_STORE_CONNECT_KEY_BASE64` | `base64 -i AuthKey_XXXX.p8` |
| `APP_STORE_CONNECT_KEY_ID` | the key ID |
| `APP_STORE_CONNECT_ISSUER_ID` | the issuer ID (shown above the keys list) |
| `APPLE_TEAM_ID` | 10-character Team ID (Membership page) |

5. Push a tag such as `v1.0.0`, or run the **iOS** workflow manually. It archives, signs with automatic cloud signing, and uploads the build to App Store Connect / TestFlight.

Local alternative on a Mac: `npm ci && npm run sync && npx cap open ios`, select your team in *Signing & Capabilities*, then Product › Archive › Distribute App.

### App Store Connect steps

1. Fill App Information, Pricing (Free), App Privacy (**Data Not Collected**) and the age rating (4+), using `docs/STORE_LISTING.md`.
2. Add screenshots (iPhone 6.9" and iPad 13"), the description, keywords, support URL and privacy policy URL.
3. Select the uploaded build › answer export compliance › Submit for Review.

Technical requirements already met: privacy manifest (`PrivacyInfo.xcprivacy`) with no tracking and no collected data, strict App Transport Security, no third-party SDKs, iOS 16+ deployment target, iPhone and iPad support, and Files-app integration.

### Export compliance

The app encrypts PDFs with AES when the user chooses **Protect PDF**, and decrypts them with **Unlock PDF**. That counts as using encryption. In App Store Connect:

- "Does your app use encryption?" → **Yes**.
- Choose the option for **standard encryption algorithms** (AES) used in addition to Apple's. The encryption only protects the user's own documents, using a published standard.
- Apple may then ask for documentation, or for confirmation of a US BIS year-end self-classification report (category 5D992.c, mass-market). Confirm this with Apple's current guidance or an adviser. It is a legal declaration, and this repo cannot make it for you.

Once answered, you can add `ITSAppUsesNonExemptEncryption` to `ios/App/App/Info.plist` so later uploads skip the question.

## 3. Updating

- Bump `version` in `package.json`, `versionName` in `android/app/build.gradle` and `MARKETING_VERSION` in Xcode.
- Build numbers come from the CI run number automatically.
