cask "glinko@beta" do
  arch arm: "arm64", intel: "x64"

  version "3.9.0-rc.3"
  sha256 arm:   "399ec5b45cc64c19ff07342b6ea3269d668a10f33fbdf487bcd1aa1faaaf0db4",
         intel: "92e44973bfedc0a1b56177c25e25694be74c26b656e540b054a858a7725d5c3c"

  # The release files keep the LemonSees-<version>-* names for now (see docs/rename/GLINKO.md).
  url "https://github.com/Altumptic/Glinko/releases/download/v#{version}/LemonSees-#{version}-#{arch}.dmg"
  name "Glinko"
  desc "Agentless security and infrastructure monitor over SSH (formerly LemonSees)"
  homepage "https://altumptic.com/products/glinko"

  conflicts_with cask: "lemonsees@beta"
  depends_on macos: :monterey

  # The app bundle and the data folder keep their old names while productName is unchanged.
  app "LemonSees.app"

  zap trash: "~/Library/Application Support/LemonSees"

  caveats <<~EOS
    Glinko (formerly LemonSees) is not signed with an Apple certificate yet, so macOS asks before the first start:
    open System Settings, Privacy & Security, and choose "Open Anyway".
    To check where the file came from first: https://github.com/Altumptic/Glinko/blob/main/docs/security/VERIFY.md
    Releases built up to 21 December 2026 verify with the repository name Altumptic/LemonSees (see that guide).
  EOS
end
