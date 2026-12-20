# Interactive shell. PATH is set once, in .zprofile.

# Oh My Zsh: prompt theme and the git aliases.
export ZSH="$HOME/.oh-my-zsh"
ZSH_THEME="robbyrussell"
plugins=(git)
source "$ZSH/oh-my-zsh.sh"

# zoxide: `z <part of a path>` jumps to a frequently used directory.
eval "$(zoxide init zsh)"

# fzf: fuzzy history (ctrl-r) and file (ctrl-t) search with previews.
# Ctrl-G replaces fzf's default alt-c for jumping into a directory.
export FZF_DEFAULT_OPTS="--style full --preview 'fzf-preview.sh {}' --bind 'focus:transform-header:file --brief {}'"
source <(fzf --zsh)
bindkey -r '\ec'
bindkey '^G' fzf-cd-widget

# Plugins from Homebrew (see Brewfile). Syntax highlighting must load last.
source "$HOMEBREW_PREFIX/share/zsh-autosuggestions/zsh-autosuggestions.zsh"
source "$HOMEBREW_PREFIX/share/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh"
