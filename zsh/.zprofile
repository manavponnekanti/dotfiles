# Login shell environment: everything on PATH is set here, once.
# (Homebrew's bin and /Library/TeX/texbin also come from /etc/paths.d.)

# Homebrew. Also sets HOMEBREW_PREFIX, which .zshrc uses.
eval "$(/opt/homebrew/bin/brew shellenv zsh)"

# CLIs that install themselves to ~/.local/bin (Claude Code, Codex, Amp,
# Antigravity). Their installers may append a duplicate of this line here;
# it can be deleted.
export PATH="$HOME/.local/bin:$PATH"

# Obsidian's command-line tool.
export PATH="$PATH:/Applications/Obsidian.app/Contents/MacOS"
