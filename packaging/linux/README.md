# Linux packages: Debian and AppImage notes

electron-builder produces three Linux artifacts (`package.json`, `build.linux`): AppImage, `deb`, `tar.gz`. Names
come from `artifactName`; the architecture token of the AppImage and deb names is expanded by electron-builder, so read
the exact names from the release page instead of guessing.

## Debian / Ubuntu (.deb)

```bash
# after verifying the file (docs/INSTALL.md)
sudo apt install ./LemonSees-<version>-<arch>.deb
```

- Executable name: `lemonsees` (`build.linux.executableName`). Maintainer field: Altumptic.
- The deb is not signed and there is no apt repository. Updates are manual (LemonSees only checks for a new version when
  you ask it to).
- Remove with `sudo apt remove <package name>` (see `dpkg -l | grep -i lemonsees`). This keeps your data; erase it in the
  app first (Settings, Erase all data).
- The Debian package name and its dependency list were not inspected here; run `dpkg-deb -I <file>` to see them.

## AppImage

```bash
chmod +x LemonSees-<version>-<arch>.AppImage
./LemonSees-<version>-<arch>.AppImage
```

- Portable mode: create a folder `LemonSees-data/` next to the AppImage. If it exists and is writable, LemonSees keeps
  its data there instead of in the user profile (`electron/main.js`). In portable mode the vault key stays next to the
  data so the folder can be moved.
- On systems without FUSE 2 run it with `--appimage-extract-and-run` or install FUSE; this is a property of AppImage,
  not of LemonSees.

## Arch Linux

See `packaging/aur/` and `packaging/README.md`. Template only, not published.
