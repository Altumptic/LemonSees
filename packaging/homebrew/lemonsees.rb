# Homebrew cask TEMPLATE for LemonSees. Do not edit the placeholders by hand:
#   node scripts/gen-packaging.mjs --version X.Y.Z --sums SHA256SUMS --out <dir>
# The generator refuses pre-release versions (-rc.N, -beta.N): a cask tracks stable releases only.
# Not published anywhere. Submitting it to a tap is a maintainer decision (see packaging/README.md).
cask "lemonsees" do
  arch arm: "arm64", intel: "x64"

  version "@VERSION@"
  sha256 arm:   "@SHA256:mac_arm64_dmg@",
         intel: "@SHA256:mac_x64_dmg@"

  url "https://github.com/Altumptic/LemonSees/releases/download/v#{version}/LemonSees-#{version}-#{arch}.dmg",
      verified: "github.com/Altumptic/LemonSees/"
  name "LemonSees"
  desc "Agentless SSH-based security and infrastructure monitor"
  homepage "https://github.com/Altumptic/LemonSees"

  # GitHub's "latest" release never includes pre-releases.
  livecheck do
    url :url
    strategy :github_latest
  end

  app "LemonSees.app"

  # Only LemonSees' own settings and data (hosts, incidents, vault key). Nothing else is touched.
  zap trash: "~/Library/Application Support/lemonsees/config"

  caveats <<~EOS
    This build is not code-signed or notarized (documented exception in docs/security/SECURITY-NOTES.md).
    Verify the download first: https://github.com/Altumptic/LemonSees/blob/main/docs/security/VERIFY.md
    macOS may ask you to allow it in System Settings > Privacy & Security.
  EOS
end
