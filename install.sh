#!/bin/sh
# team-atlas installer: run once per machine.
#
#   curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/team-atlas/v0.6.1/install.sh | bash
#
# What it does (it prints this before doing it, and --dry-run prints it and stops):
#   1. puts the engine (a git checkout of a release) in   $ATLAS_HOME/engine        default ~/.atlas/engine
#   2. links the `atlas` command at                       $ATLAS_BIN_DIR/atlas      default ~/.local/bin/atlas
#   3. installs the Cursor skill that provides /atlas at  ~/.cursor/skills/atlas/SKILL.md
# It never uses sudo, never edits shell startup files (if the bin directory is not on your PATH it prints the line to
# add), and stops without changing anything if an `atlas` that is not ours, or a ~/.cursor/skills/atlas that is not
# ours, already exists. Running it again is safe: it checks and updates what it put there.
#
# Options (after `bash -s --` when piped):  --dry-run   --version <tag>   --help
# Environment:  ATLAS_VERSION (a release tag, default: the one this script came with)   ATLAS_HOME   ATLAS_BIN_DIR
#               ATLAS_REPO (owner/name on GitHub, for a fork)   ATLAS_REPO_URL (a full git URL; overrides ATLAS_REPO)
# Works on macOS, Linux and WSL. Native Windows is not covered. Needs Node 18.17+ and git.

# Everything is inside main(), called on the last line, so a download cut short cannot run half a script.
main() {
  set -eu

  DEFAULT_VERSION="v0.6.1"
  DRY_RUN=0
  VERSION="${ATLAS_VERSION:-}"
  EXPLICIT=0
  [ -n "$VERSION" ] && EXPLICIT=1

  while [ $# -gt 0 ]; do
    case "$1" in
      --dry-run) DRY_RUN=1 ;;
      --version)
        [ $# -ge 2 ] || die "--version needs a value, for example --version v0.6.1"
        VERSION="$2"; EXPLICIT=1; shift ;;
      -h|--help)
        say "atlas installer. Puts the engine in ~/.atlas/engine, links ~/.local/bin/atlas, installs the /atlas Cursor skill."
        say "Options: --dry-run (say what would happen, change nothing)   --version <tag> (default $DEFAULT_VERSION)"
        say "Environment: ATLAS_VERSION  ATLAS_HOME  ATLAS_BIN_DIR  ATLAS_REPO (owner/name)  ATLAS_REPO_URL"
        return 0 ;;
      *) die "unknown option: $1 (try --help)" ;;
    esac
    shift
  done
  [ -n "$VERSION" ] || VERSION="$DEFAULT_VERSION"

  # ---- validate everything that came from outside before it is used anywhere --------------------------------------
  case "$VERSION" in [0-9]*) VERSION="v$VERSION" ;; esac
  printf '%s' "$VERSION" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._/-]{0,60}$' || die "invalid version: it must look like v0.6.1"
  case "$VERSION" in *..*|*/|*//*) die "invalid version: $VERSION" ;; esac

  REPO="${ATLAS_REPO:-chauthehienp3c1/team-atlas}"
  printf '%s' "$REPO" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$' || die "invalid ATLAS_REPO: it must look like owner/name"
  REPO_URL="${ATLAS_REPO_URL:-https://github.com/$REPO.git}"
  case "$REPO_URL" in -*) die "invalid ATLAS_REPO_URL" ;; esac

  [ -n "${HOME:-}" ] || die "HOME is not set"
  case "$HOME" in /*) ;; *) die "HOME must be an absolute path" ;; esac
  ATLAS_HOME="${ATLAS_HOME:-$HOME/.atlas}"
  BIN_DIR="${ATLAS_BIN_DIR:-$HOME/.local/bin}"
  SKILLS_DIR="$HOME/.cursor/skills"
  for p in "$ATLAS_HOME" "$BIN_DIR"; do
    case "$p" in /*) ;; *) die "paths must be absolute: $p" ;; esac
    case "$p" in *"
"*) die "paths must not contain line breaks" ;; esac
  done
  ENGINE="$ATLAS_HOME/engine"
  SHIM="$BIN_DIR/atlas"
  SKILL_DIR="$SKILLS_DIR/atlas"

  # ---- what this machine is ---------------------------------------------------------------------------------------
  case "$(uname -s 2>/dev/null || echo unknown)" in
    Darwin|Linux) ;;
    MINGW*|MSYS*|CYGWIN*) die "this installer does not cover native Windows. Use WSL (Windows Subsystem for Linux) and run it there." ;;
    *) die "unsupported system $(uname -s). It covers macOS, Linux and WSL." ;;
  esac
  command -v git >/dev/null 2>&1 || die "git is not installed. Install git, then run this again."
  command -v node >/dev/null 2>&1 || die "Node.js is not installed. Install Node 18.17 or newer (https://nodejs.org), then run this again."
  node -e 'var v=process.versions.node.split(".").map(Number);process.exit(v[0]>18||(v[0]===18&&v[1]>=17)?0:1)' \
    || die "Node.js $(node -p process.versions.node) is too old. atlas needs 18.17 or newer."

  # ---- look at what is already there, and refuse before changing anything -----------------------------------------
  ENGINE_STATE="new"
  if [ -e "$ENGINE" ] || [ -L "$ENGINE" ]; then
    if [ -d "$ENGINE" ] && [ -z "$(ls -A "$ENGINE" 2>/dev/null)" ]; then
      ENGINE_STATE="new"
    elif is_our_engine "$ENGINE"; then
      ENGINE_STATE="ours"
      [ -z "$(git -C "$ENGINE" status --porcelain 2>/dev/null)" ] || die "$ENGINE has local changes. Move or discard them, or delete $ENGINE, then run this again."
    else
      die "$ENGINE exists and is not an atlas engine. Move it away and run this again; nothing was changed."
    fi
  fi

  ENGINE_REAL=""
  if [ "$ENGINE_STATE" = "ours" ]; then ENGINE_REAL="$(real_path "$ENGINE")"; fi
  SHIM_STATE="new"
  if [ -e "$SHIM" ] || [ -L "$SHIM" ]; then
    if [ -L "$SHIM" ] && [ "$ENGINE_STATE" = "ours" ] && [ "$(real_path "$SHIM")" = "$ENGINE_REAL/bin/atlas" ]; then SHIM_STATE="ours"
    elif [ -L "$SHIM" ] && [ "$(readlink "$SHIM")" = "$ENGINE/bin/atlas" ]; then SHIM_STATE="ours"
    else die "$SHIM already exists and is not the atlas command this installer makes. Nothing was changed. Remove it or set ATLAS_BIN_DIR to another folder."; fi
  fi
  ON_PATH="$(command -v atlas 2>/dev/null || true)"
  if [ -n "$ON_PATH" ] && [ "$SHIM_STATE" != "ours" ]; then
    OTHER="$(real_path "$ON_PATH")"
    if [ "$ENGINE_STATE" != "ours" ] || [ "$OTHER" != "$ENGINE_REAL/bin/atlas" ]; then
      die "an \`atlas\` command that is not this tool is already on your PATH: $ON_PATH. (MongoDB Atlas and Ariga's atlas also use that name.) Nothing was changed. Run the installer again with ATLAS_BIN_DIR set to a folder that comes earlier on your PATH, or remove the other one."
    fi
  fi
  SKILL_STATE="new"
  if [ -e "$SKILL_DIR" ] || [ -L "$SKILL_DIR" ]; then
    if [ -d "$SKILL_DIR" ] && [ ! -L "$SKILL_DIR" ] && [ "$(ls -A "$SKILL_DIR" | wc -l | tr -d ' ')" = "1" ] && [ -f "$SKILL_DIR/SKILL.md" ] && grep -q 'atlas-global-skill' "$SKILL_DIR/SKILL.md"; then
      SKILL_STATE="ours"
    elif [ -d "$SKILL_DIR" ] && [ ! -L "$SKILL_DIR" ] && [ -z "$(ls -A "$SKILL_DIR")" ]; then
      SKILL_STATE="new"
    else
      die "$SKILL_DIR already exists and is not the atlas skill. Nothing was changed. Rename or remove it and run this again."
    fi
  fi

  # ---- say what is about to happen ---------------------------------------------------------------------------------
  say "atlas installer"
  say "  release:   $VERSION  (from $REPO_URL)"
  say ""
  say "This will, and nothing else:"
  if [ "$ENGINE_STATE" = "ours" ]; then say "  1. update the engine already at   $ENGINE   (a git checkout; no sudo)"; else say "  1. put the engine in              $ENGINE   (a git checkout; no sudo)"; fi
  if [ "$SHIM_STATE" = "ours" ]; then say "  2. keep the command link          $SHIM -> $ENGINE/bin/atlas"; else say "  2. link the atlas command         $SHIM -> $ENGINE/bin/atlas"; fi
  if [ "$SKILL_STATE" = "ours" ]; then say "  3. refresh the Cursor skill       $SKILL_DIR/SKILL.md   (/atlas)"; else say "  3. install the Cursor skill       $SKILL_DIR/SKILL.md   (/atlas)"; fi
  say "It does not edit your shell startup files and does not use sudo."
  say ""
  if [ "$DRY_RUN" = "1" ]; then say "--dry-run: nothing was changed."; return 0; fi

  # ---- 1. the engine ----------------------------------------------------------------------------------------------
  mkdir -p "$ATLAS_HOME"
  if [ "$ENGINE_STATE" = "ours" ]; then
    CURRENT="$(node -p 'require(process.argv[1]).version' "$ENGINE/package.json" 2>/dev/null || echo 0.0.0)"
    git_net "$ENGINE" fetch --tags --force --quiet origin || die "could not fetch releases from $REPO_URL"
    if [ "$EXPLICIT" = "0" ] && version_gt "$CURRENT" "${VERSION#v}"; then
      say "  ok  the installed engine ($CURRENT) is newer than $VERSION, so it was left as it is. Use \`atlas self-update\` to follow releases."
    else
      git -C "$ENGINE" rev-parse --verify --quiet "refs/tags/$VERSION^{commit}" >/dev/null 2>&1 || die "no release $VERSION in $REPO_URL"
      git -C "$ENGINE" checkout --quiet --detach "refs/tags/$VERSION"
      say "  ok  engine at $VERSION ($ENGINE)"
    fi
  else
    TMP="$ATLAS_HOME/engine.new.$$"
    trap 'rm -rf "$TMP"' EXIT
    rm -rf "$TMP"
    [ -d "$ENGINE" ] && rmdir "$ENGINE" 2>/dev/null || true
    git_clone "$TMP" || die "could not fetch $VERSION from $REPO_URL. If the repository is private, install and log in to the GitHub CLI (gh auth login) and run this again."
    is_our_engine "$TMP" || die "$REPO_URL at $VERSION does not look like team-atlas; nothing was installed."
    mv "$TMP" "$ENGINE"
    trap - EXIT
    say "  ok  engine at $VERSION ($ENGINE)"
  fi
  [ -f "$ENGINE/global/skills/atlas/SKILL.md" ] || die "this release has no global skill file; nothing more was done."

  # ---- 2. the command ---------------------------------------------------------------------------------------------
  mkdir -p "$BIN_DIR"
  ln -sfn "$ENGINE/bin/atlas" "$SHIM"
  chmod +x "$ENGINE/bin/atlas" 2>/dev/null || true
  say "  ok  command: $SHIM"

  # ---- 3. the Cursor skill ----------------------------------------------------------------------------------------
  mkdir -p "$SKILL_DIR"
  cp "$ENGINE/global/skills/atlas/SKILL.md" "$SKILL_DIR/SKILL.md.new.$$"
  mv "$SKILL_DIR/SKILL.md.new.$$" "$SKILL_DIR/SKILL.md"
  say "  ok  Cursor skill: $SKILL_DIR/SKILL.md"

  # ---- check it works, then the next step ------------------------------------------------------------------------
  INSTALLED="$(node "$ENGINE/bin/atlas" --version 2>/dev/null)" || die "installed, but \`atlas --version\` failed"
  say ""
  say "Installed atlas $INSTALLED."
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *)
      say ""
      say "$BIN_DIR is not on your PATH yet. Add this line to your shell startup file (~/.zshrc, ~/.bashrc), then open a new terminal:"
      say ""
      say "  export PATH=\"$BIN_DIR:\$PATH\""
      ;;
  esac
  say ""
  say "Next, for a team:"
  say "  atlas init <team>-atlas --team \"<Team>\"   create the team's workspace (skip if the team already has one: git clone it)"
  say "  then cd into it and run: atlas status   (it says what to do next, each time)"
  say "Bringing material in is done here with atlas ingest; the catch-up (/atlas-onboard) is typed in Cursor chat."
  say "In Cursor, /atlas explains this and finds the folder for you. Update later with: atlas self-update"
}

say() { printf '%s\n' "$*"; }
die() { printf 'atlas install: %s\n' "$*" >&2; exit 1; }

# A directory is ours if it is a team-atlas checkout.
is_our_engine() {
  [ -f "$1/package.json" ] && [ -f "$1/bin/atlas" ] && grep -q '"name": "team-atlas"' "$1/package.json"
}

real_path() {
  node -e 'try{console.log(require("fs").realpathSync(process.argv[1]))}catch(e){console.log(process.argv[1])}' "$1"
}

# version_gt A B: is A a newer version than B? (plain numbers a.b.c)
version_gt() {
  node -e 'var a=process.argv[1].split("-")[0].split(".").map(Number),b=process.argv[2].split("-")[0].split(".").map(Number);for(var i=0;i<3;i++){if((a[i]||0)!==(b[i]||0))process.exit((a[i]||0)>(b[i]||0)?0:1)}process.exit(1)' "$1" "$2"
}

# Run git against the network. The engine is public, so this is tried without any credentials first (and never
# prompts). Only if that fails and the GitHub CLI is logged in is it tried once more with gh's credentials, which is
# what a private fork needs. No token is read or printed by this script.
git_net() {
  _dir="$1"; shift
  _err="$(mktemp "${TMPDIR:-/tmp}/atlas-install.XXXXXX")"
  if GIT_TERMINAL_PROMPT=0 git -C "$_dir" "$@" 2>"$_err"; then rm -f "$_err"; return 0; fi
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if GIT_TERMINAL_PROMPT=0 git -C "$_dir" -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@" 2>"$_err"; then rm -f "$_err"; return 0; fi
  fi
  sed 's#\(https\{0,1\}://\)[^/@ ]*@#\1#g' "$_err" >&2; rm -f "$_err"
  return 1
}

git_clone() {
  _dest="$1"
  _err="$(mktemp "${TMPDIR:-/tmp}/atlas-install.XXXXXX")"
  if GIT_TERMINAL_PROMPT=0 git -c advice.detachedHead=false clone --quiet --branch "$VERSION" -- "$REPO_URL" "$_dest" 2>"$_err"; then rm -f "$_err"; return 0; fi
  rm -rf "$_dest"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if GIT_TERMINAL_PROMPT=0 git -c advice.detachedHead=false -c credential.helper= -c 'credential.helper=!gh auth git-credential' clone --quiet --branch "$VERSION" -- "$REPO_URL" "$_dest" 2>"$_err"; then rm -f "$_err"; return 0; fi
    rm -rf "$_dest"
  fi
  sed 's#\(https\{0,1\}://\)[^/@ ]*@#\1#g' "$_err" >&2; rm -f "$_err"
  return 1
}

main "$@"
