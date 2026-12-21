# Altumptic Homebrew Tap

Official Homebrew tap for [Altumptic](https://altumptic.com) tools.

## Glinko (formerly LemonSees)

Install the current pre-release cask:

```bash
brew tap altumptic/tap
brew install --cask glinko@beta
```

Glinko was called LemonSees until 21 December 2026. If you installed `lemonsees@beta` earlier it keeps working and points
at the same release file. The two casks install the same app, so Homebrew will not install both at once
(`brew uninstall --cask lemonsees@beta` first). Your data is not touched.

To verify the downloaded archive first: [docs/security/VERIFY.md](https://github.com/Altumptic/Glinko/blob/main/docs/security/VERIFY.md).

> **Note:** macOS builds are not Apple-notarized yet. After verifying, open Glinko once, then choose *System Settings → Privacy & Security → Open Anyway*.
>
> Support: `support@altumptic.com` · Security: `security@altumptic.com`
