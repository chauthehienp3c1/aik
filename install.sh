#!/bin/sh
# aik installer: run once per machine.
#
#   curl -fsSL https://raw.githubusercontent.com/chauthehienp3c1/aik/v0.19.0/install.sh | bash
#
# What it does (it prints this before doing it, and --dry-run prints it and stops):
#   1. puts the engine (a git checkout of a release) in   $AIK_HOME/engine      default ~/.aik/engine
#      then installs the engine's document libraries (Word, Excel, PDF, HTML readers) there with `npm ci --omit=dev`,
#      from the lock file shipped with the release; this needs network access to the npm registry (there is no offline bundle yet)
#   2. links the `aik` command in a folder that is already on your PATH and that you can write to, so it works in the
#      terminal you are typing in:  the first of /opt/homebrew/bin /usr/local/bin ~/bin ~/.local/bin that qualifies.
#      If none does it uses ~/.local/bin and adds one marked line (`# added by aik installer`) to your shell's startup
#      file (~/.zshrc, ~/.bash_profile / ~/.bashrc, ~/.config/fish/conf.d/aik.fish, ~/.profile), once; then it tells you
#      the one command that makes the current terminal pick it up.
#   3. installs the Cursor skills that provide /aik at    ~/.cursor/skills/aik/SKILL.md
#      and one thin /aik-<verb> command per verb at        ~/.cursor/skills/aik-<verb>/SKILL.md
#      (so the commands work from any folder; each finds the team workspace and follows its own instructions)
#   4. installs one always-applied rule, the professional-work standard, at   ~/.cursor/rules/aik-professional-work.mdc
#      and, only if ~/.claude already exists, at                              ~/.claude/rules/aik-professional-work.md
#      and, only if ~/.gemini already exists (Google Antigravity), at         ~/.gemini/config/rules/aik-professional-work.md
#      and, only if the Codex home already exists ($CODEX_HOME, default ~/.codex), as one marked block inside its AGENTS.md
#      (your own text there is never touched; nothing is written while a non-empty AGENTS.override.md exists, which Codex reads instead)
#      (it points at the standard and playbooks kept in the engine; a file with that name that is not ours is left alone)
# It never uses sudo, never edits a startup file unless it had to fall back to a folder that is not on your PATH (and
# never with AIK_NO_MODIFY_PATH=1: then it prints the line to add), and stops without changing anything if an `aik` that
# is not ours, or a ~/.cursor/skills/aik that is not ours, already exists. A ~/.cursor/skills/aik-<verb> that is not
# ours is left alone (that one command is then unavailable). Running it again is safe: it checks and updates what it put there.
#
# Options (after `bash -s --` when piped):  --dry-run   --version <tag>   --help
# Environment:  AIK_VERSION (a release tag, default: the one this script came with)   AIK_HOME   AIK_BIN_DIR (use exactly
#               this folder for the command)   AIK_BIN_CANDIDATES (colon-separated folders to try instead of the default
#               list)   AIK_NO_MODIFY_PATH=1 (do not edit shell startup files)
#               AIK_REPO (owner/name on GitHub, for a fork)   AIK_REPO_URL (a full git URL; overrides AIK_REPO)
#               AIK_INSTALL_SOURCE (absolute path to a local aik git checkout; no network fetch for the engine)
# Remove the rule later with: node ~/.aik/engine/src/globalrules.mjs remove
# Works on macOS, Linux and WSL. Native Windows is not covered. Needs Node 18.17+ and git.

# Everything is inside main(), called on the last line, so a download cut short cannot run half a script.
main() {
  set -eu

  DEFAULT_VERSION="main"
  DRY_RUN=0
  VERSION="${AIK_VERSION:-}"
  EXPLICIT=0
  [ -n "$VERSION" ] && EXPLICIT=1

  while [ $# -gt 0 ]; do
    case "$1" in
      --dry-run) DRY_RUN=1 ;;
      --version)
        [ $# -ge 2 ] || die "--version needs a value, for example --version v0.9.0"
        VERSION="$2"; EXPLICIT=1; shift ;;
      -h|--help)
        say "aik installer. Puts the engine in ~/.aik/engine, links the aik command in a folder already on your PATH (else ~/.local/bin and a marked line in your shell startup file), installs the /aik Cursor skill and one /aik-<verb> Cursor command per verb (they work from any folder), and the always-applied professional-work rule for Cursor (and for Claude Code if ~/.claude exists)."
        say "Options: --dry-run (say what would happen, change nothing)   --version <main|tag> (default $DEFAULT_VERSION; use vX.Y.Z for a release tag)"
        say "Environment: AIK_VERSION  AIK_HOME  AIK_BIN_DIR  AIK_BIN_CANDIDATES  AIK_NO_MODIFY_PATH=1  AIK_REPO  AIK_REPO_URL  AIK_INSTALL_SOURCE"
        return 0 ;;
      *) die "unknown option: $1 (try --help)" ;;
    esac
    shift
  done
  [ -n "$VERSION" ] || VERSION="$DEFAULT_VERSION"

  # ---- validate everything that came from outside before it is used anywhere --------------------------------------
  case "$VERSION" in [0-9]*) VERSION="v$VERSION" ;; esac
  printf '%s' "$VERSION" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._/-]{0,60}$' || die "invalid version: it must look like v0.9.0"
  case "$VERSION" in *..*|*/|*//*) die "invalid version: $VERSION" ;; esac

  REPO="${AIK_REPO:-chauthehienp3c1/aik}"
  printf '%s' "$REPO" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$' || die "invalid AIK_REPO: it must look like owner/name"
  REPO_URL="${AIK_REPO_URL:-https://github.com/$REPO.git}"
  case "$REPO_URL" in -*) die "invalid AIK_REPO_URL" ;; esac

  [ -n "${HOME:-}" ] || die "HOME is not set"
  case "$HOME" in /*) ;; *) die "HOME must be an absolute path" ;; esac
  AIK_HOME="${AIK_HOME:-$HOME/.aik}"
  SKILLS_DIR="$HOME/.cursor/skills"
  RULES_DIR="$HOME/.cursor/rules"
  # Codex's home: $CODEX_HOME when it is an absolute path, else ~/.codex (a relative CODEX_HOME is ignored by aik: nothing is written for Codex)
  CODEX_DIR="$HOME/.codex"
  if [ -n "${CODEX_HOME:-}" ]; then case "$CODEX_HOME" in /*) CODEX_DIR="$CODEX_HOME" ;; *) CODEX_DIR="" ;; esac; fi
  ENGINE="$AIK_HOME/engine"
  SKILL_DIR="$SKILLS_DIR/aik"
  case "${AIK_NO_MODIFY_PATH:-}" in ""|0) NO_MODIFY=0 ;; *) NO_MODIFY=1 ;; esac
  case "${AIK_INSTALL_ENGINE_ONLY:-}" in ""|0) ENGINE_ONLY=0 ;; *) ENGINE_ONLY=1 ;; esac

  INSTALL_SOURCE="${AIK_INSTALL_SOURCE:-}"
  if [ -n "$INSTALL_SOURCE" ]; then
    case "$INSTALL_SOURCE" in /*) ;; *) die "AIK_INSTALL_SOURCE must be an absolute path" ;; esac
    is_our_engine "$INSTALL_SOURCE" || die "$INSTALL_SOURCE does not look like an aik checkout"
  fi

  # ---- what this machine is ---------------------------------------------------------------------------------------
  case "$(uname -s 2>/dev/null || echo unknown)" in
    Darwin|Linux) ;;
    MINGW*|MSYS*|CYGWIN*) die "this installer does not cover native Windows. Use WSL (Windows Subsystem for Linux) and run it there." ;;
    *) die "unsupported system $(uname -s). It covers macOS, Linux and WSL." ;;
  esac
  command -v git >/dev/null 2>&1 || die "git is not installed. Install git, then run this again."
  command -v node >/dev/null 2>&1 || die "Node.js is not installed. Install Node 18.17 or newer (https://nodejs.org), then run this again."
  node -e 'var v=process.versions.node.split(".").map(Number);process.exit(v[0]>18||(v[0]===18&&v[1]>=17)?0:1)' \
    || die "Node.js $(node -p process.versions.node) is too old. aik needs 18.17 or newer."

  # ---- look at what is already there, and refuse before changing anything -----------------------------------------
  ENGINE_STATE="new"
  if [ -e "$ENGINE" ] || [ -L "$ENGINE" ]; then
    if [ -d "$ENGINE" ] && [ -z "$(ls -A "$ENGINE" 2>/dev/null)" ]; then
      ENGINE_STATE="new"
    elif is_our_engine "$ENGINE"; then
      ENGINE_STATE="ours"
      [ -z "$(git -C "$ENGINE" status --porcelain 2>/dev/null)" ] || die "$ENGINE has local changes. Move or discard them, or delete $ENGINE, then run this again."
    else
      die "$ENGINE exists and is not an aik engine. Move it away and run this again; nothing was changed."
    fi
  fi

  ENGINE_REAL=""
  if [ "$ENGINE_STATE" = "ours" ]; then ENGINE_REAL="$(real_path "$ENGINE")"; fi
  ON_PATH="$(command -v aik 2>/dev/null || true)"
  OURS_ON_PATH=""
  if [ -n "$ON_PATH" ]; then
    OTHER="$(real_path "$ON_PATH")"
    if [ "$ENGINE_STATE" = "ours" ] && [ "$OTHER" = "$ENGINE_REAL/bin/aik" ]; then OURS_ON_PATH="$ON_PATH"
    else die "an \`aik\` command that is not this tool is already on your PATH: $ON_PATH. (Another tool uses that name.) Nothing was changed. Run the installer again with AIK_BIN_DIR set to a folder that comes earlier on your PATH, or remove the other one."; fi
  fi

  # Where the command goes: an explicit AIK_BIN_DIR; else where our command already is on PATH; else the first folder
  # that is on PATH and writable (so it works in this terminal, no sudo); else ~/.local/bin plus a PATH line.
  BIN_AUTO=0
  if [ -n "${AIK_BIN_DIR:-}" ]; then BIN_DIR="$AIK_BIN_DIR"; BIN_WHY="AIK_BIN_DIR"
  elif [ -n "$OURS_ON_PATH" ]; then BIN_DIR="$(dirname "$OURS_ON_PATH")"; BIN_WHY="where the installed command already is"
  else
    BIN_AUTO=1
    BIN_DIR="$(pick_bin_dir)"
    if [ -n "$BIN_DIR" ]; then BIN_WHY="already on your PATH and writable by you"
    else BIN_DIR="$HOME/.local/bin"; BIN_WHY="no writable folder on your PATH was found"; fi
  fi
  for p in "$AIK_HOME" "$BIN_DIR"; do
    case "$p" in /*) ;; *) die "paths must be absolute: $p" ;; esac
    case "$p" in *"
"*) die "paths must not contain line breaks" ;; esac
  done
  SHIM="$BIN_DIR/aik"
  BIN_ON_PATH=0
  case ":$PATH:" in *":$BIN_DIR:"*|*":$BIN_DIR/:"*) BIN_ON_PATH=1 ;; esac
  SHIM_STATE="new"
  if [ -e "$SHIM" ] || [ -L "$SHIM" ]; then
    if [ -L "$SHIM" ] && [ "$ENGINE_STATE" = "ours" ] && [ "$(real_path "$SHIM")" = "$ENGINE_REAL/bin/aik" ]; then SHIM_STATE="ours"
    elif [ -L "$SHIM" ] && [ "$(readlink "$SHIM")" = "$ENGINE/bin/aik" ]; then SHIM_STATE="ours"
    else die "$SHIM already exists and is not the aik command this installer makes. Nothing was changed. Remove it or set AIK_BIN_DIR to another folder."; fi
  fi
  # An earlier install (before the command moved to a folder on PATH) may have left our link in ~/.local/bin.
  OLD_LINK=""
  if [ "$BIN_AUTO" = "1" ] && [ "$BIN_DIR" != "$HOME/.local/bin" ] && [ -L "$HOME/.local/bin/aik" ] && [ "$(readlink "$HOME/.local/bin/aik")" = "$ENGINE/bin/aik" ]; then OLD_LINK="$HOME/.local/bin/aik"; fi
  RULE_CURSOR_STATE="$(rule_state "$RULES_DIR/aik-professional-work.mdc")"
  RULE_CLAUDE_STATE="skip"
  if [ -d "$HOME/.claude" ]; then RULE_CLAUDE_STATE="$(rule_state "$HOME/.claude/rules/aik-professional-work.md")"; fi
  RULE_CODEX_STATE="skip"
  if [ -z "$CODEX_DIR" ]; then RULE_CODEX_STATE="badhome"
  elif [ -d "$CODEX_DIR" ]; then RULE_CODEX_STATE="$(codex_rule_state "$CODEX_DIR")"; fi
  RULE_GEMINI_STATE="skip"
  if [ -d "$HOME/.gemini" ]; then RULE_GEMINI_STATE="$(rule_state "$HOME/.gemini/config/rules/aik-professional-work.md")"; fi
  SKILL_STATE="new"
  if [ "$ENGINE_ONLY" = "0" ]; then
    if [ -e "$SKILL_DIR" ] || [ -L "$SKILL_DIR" ]; then
      if [ -d "$SKILL_DIR" ] && [ ! -L "$SKILL_DIR" ] && [ "$(ls -A "$SKILL_DIR" | wc -l | tr -d ' ')" = "1" ] && [ -f "$SKILL_DIR/SKILL.md" ] && grep -q 'aik-global-skill' "$SKILL_DIR/SKILL.md"; then
        SKILL_STATE="ours"
      elif [ -d "$SKILL_DIR" ] && [ ! -L "$SKILL_DIR" ] && [ -z "$(ls -A "$SKILL_DIR")" ]; then
        SKILL_STATE="new"
      else
        die "$SKILL_DIR already exists and is not the aik skill. Nothing was changed. Rename or remove it and run this again."
      fi
    fi
  fi

  # ---- say what is about to happen ---------------------------------------------------------------------------------
  say "aik installer"
  if [ -n "$INSTALL_SOURCE" ]; then say "  release:   $VERSION  (from $INSTALL_SOURCE)"; else say "  release:   $VERSION  (from $REPO_URL)"; fi
  say ""
  say "This will, and nothing else:"
  if [ "$ENGINE_STATE" = "ours" ]; then say "  1. update the engine already at   $ENGINE   (a git checkout; no sudo)"; else say "  1. put the engine in              $ENGINE   (a git checkout; no sudo)"; fi
  if [ "$SHIM_STATE" = "ours" ]; then say "  2. keep the command link          $SHIM -> $ENGINE/bin/aik"; else say "  2. link the aik command           $SHIM -> $ENGINE/bin/aik"; fi
  say "     ($BIN_DIR: $BIN_WHY)"
  if [ "${AIK_SKIP_DEPS:-}" = "1" ] && [ "${AIK_TEST:-}" = "1" ]; then say "     (test run: AIK_SKIP_DEPS=1, the document libraries are not installed)"
  else say "     then installs its document libraries with npm ci --omit=dev (needs network access to the npm registry; no offline bundle yet)"; fi
  if [ -n "$OLD_LINK" ]; then say "     and remove the older link $OLD_LINK (that folder is not on your PATH)"; fi
  if [ "$ENGINE_ONLY" = "0" ]; then
    if [ "$SKILL_STATE" = "ours" ]; then say "  3. refresh the Cursor skill       $SKILL_DIR/SKILL.md   (/aik)"; else say "  3. install the Cursor skill       $SKILL_DIR/SKILL.md   (/aik)"; fi
    say "     and one Cursor command per verb $SKILLS_DIR/aik-<verb>/SKILL.md   (/aik-ask, /aik-onboard, ...; only folders that are ours)"
    if [ -d "$HOME/.claude" ]; then say "     and install/refresh them for Claude Code  $HOME/.claude/skills/aik(-<verb>)/SKILL.md"; else say "     (no ~/.claude folder, so no skills are written for Claude Code)"; fi
    if [ -n "$CODEX_DIR" ] && [ -d "$CODEX_DIR" ]; then say "     and install/refresh them for Codex        $HOME/.agents/skills/aik(-<verb>)/SKILL.md"; elif [ -z "$CODEX_DIR" ]; then say "     (CODEX_HOME is not an absolute path, so no skills are written for Codex)"; else say "     (no Codex home folder, so no skills are written for Codex)"; fi
    if [ -d "$HOME/.gemini" ]; then say "     and install/refresh them for Antigravity  $HOME/.gemini/config/skills/aik(-<verb>)/SKILL.md"; else say "     (no ~/.gemini folder, so no skills are written for Antigravity)"; fi
    case "$RULE_CURSOR_STATE" in
      ours) say "  4. refresh the always-applied rule  $RULES_DIR/aik-professional-work.mdc   (professional work standard)" ;;
      foreign) say "  4. leave alone                      $RULES_DIR/aik-professional-work.mdc   (exists and is not ours; the rule will not be installed for Cursor)" ;;
      *) say "  4. install the always-applied rule  $RULES_DIR/aik-professional-work.mdc   (professional work standard)" ;;
    esac
    case "$RULE_CLAUDE_STATE" in
      ours) say "     and refresh it for Claude Code    $HOME/.claude/rules/aik-professional-work.md" ;;
      foreign) say "     and leave alone for Claude Code   $HOME/.claude/rules/aik-professional-work.md   (exists and is not ours)" ;;
      new) say "     and install it for Claude Code    $HOME/.claude/rules/aik-professional-work.md" ;;
      *) say "     (no ~/.claude folder, so nothing is written for Claude Code)" ;;
    esac
    case "$RULE_CODEX_STATE" in
      ours) say "     and refresh it for Codex          $CODEX_DIR/AGENTS.md   (only the aik block)" ;;
      new) say "     and install it for Codex          $CODEX_DIR/AGENTS.md   (one marked block; your own text stays as it is)" ;;
      overridden) say "     and leave alone for Codex         $CODEX_DIR/AGENTS.md   (a non-empty AGENTS.override.md exists, so Codex would ignore it)" ;;
      foreign) say "     and leave alone for Codex         $CODEX_DIR/AGENTS.md   (a symlink or hard link, or aik markers that are unterminated, repeated or nested)" ;;
      toolarge) say "     and leave alone for Codex         $CODEX_DIR/AGENTS.md   (already over 24 KiB, so the block would pass Codex's size budget)" ;;
      badhome) say "     (CODEX_HOME is not an absolute path, so it is ignored and nothing is written for Codex)" ;;
      *) say "     (no Codex home folder, so nothing is written for Codex)" ;;
    esac
    case "$RULE_GEMINI_STATE" in
      ours) say "     and refresh it for Antigravity    $HOME/.gemini/config/rules/aik-professional-work.md" ;;
      foreign) say "     and leave alone for Antigravity   $HOME/.gemini/config/rules/aik-professional-work.md   (exists and is not ours)" ;;
      new) say "     and install it for Antigravity    $HOME/.gemini/config/rules/aik-professional-work.md" ;;
      *) say "     (no ~/.gemini folder, so nothing is written for Antigravity)" ;;
    esac
  else say "  (Cursor commands and the rule are skipped; run \`aik update\` after the engine move.)"
  fi
  if [ "$BIN_ON_PATH" = "1" ]; then
    say "$BIN_DIR is already on your PATH, so no shell startup file is edited. Nothing uses sudo."
  elif [ "$NO_MODIFY" = "1" ]; then
    say "$BIN_DIR is not on your PATH. AIK_NO_MODIFY_PATH is set, so no shell startup file is edited: you will be told the line to add. Nothing uses sudo."
  else
    say "$BIN_DIR is not on your PATH, so this also adds one line marked \"# added by aik installer\" to your shell startup file ($(startup_hint)), once. Opt out: AIK_NO_MODIFY_PATH=1. Nothing uses sudo."
  fi
  say ""
  if [ "$DRY_RUN" = "1" ]; then say "--dry-run: nothing was changed."; return 0; fi

  # ---- 1. the engine ----------------------------------------------------------------------------------------------
  mkdir -p "$AIK_HOME"
  if [ "$ENGINE_STATE" = "ours" ]; then
    CURRENT="$(node -p 'require(process.argv[1]).version' "$ENGINE/package.json" 2>/dev/null || echo 0.0.0)"
    if [ -n "$INSTALL_SOURCE" ]; then
      git -C "$ENGINE" fetch --tags --force --quiet "$INSTALL_SOURCE" || die "could not fetch from $INSTALL_SOURCE"
    else
      git_net "$ENGINE" fetch --tags --force --quiet origin || die "could not fetch releases from $REPO_URL"
    fi
    if [ "$EXPLICIT" = "0" ] && { [ "$VERSION" = "main" ] || [ "$VERSION" = "master" ]; }; then
      _src="${INSTALL_SOURCE:-$ENGINE}"
      _main_ver="$(node -p 'require(process.argv[1]).version' "$_src/package.json" 2>/dev/null || echo 0.0.0)"
      if version_gt "$CURRENT" "$_main_ver"; then
        say "  ok  the installed engine ($CURRENT) is newer than main (v${_main_ver}), so it was left as it is. Use \`aik update\` to track main, or \`install.sh --version vX.Y.Z\` for a release tag."
      else
        engine_checkout_version "$ENGINE" || die "could not check out $VERSION from ${INSTALL_SOURCE:-$REPO_URL}"
        say "  ok  engine at main (v${_main_ver}) ($ENGINE)"
      fi
    elif [ "$EXPLICIT" = "0" ] && version_gt "$CURRENT" "${VERSION#v}"; then
      say "  ok  the installed engine ($CURRENT) is newer than $VERSION, so it was left as it is. Use \`aik update\` to follow main, or \`install.sh --version vX.Y.Z\` for a release tag."
    else
      engine_checkout_version "$ENGINE" || die "no release $VERSION in ${INSTALL_SOURCE:-$REPO_URL}"
      say "  ok  engine at $VERSION ($ENGINE)"
    fi
  else
    TMP="$AIK_HOME/engine.new.$$"
    trap 'rm -rf "$TMP"' EXIT
    rm -rf "$TMP"
    [ -d "$ENGINE" ] && rmdir "$ENGINE" 2>/dev/null || true
    if [ -n "$INSTALL_SOURCE" ]; then
      git_clone_local "$TMP" || die "could not copy $VERSION from $INSTALL_SOURCE"
    else
      git_clone "$TMP" || die "could not fetch $VERSION from $REPO_URL. If the repository is private, install and log in to the GitHub CLI (gh auth login) and run this again."
    fi
    is_our_engine "$TMP" || die "$REPO_URL at $VERSION does not look like aik; nothing was installed."
    mv "$TMP" "$ENGINE"
    trap - EXIT
    say "  ok  engine at $VERSION ($ENGINE)"
  fi
  [ -f "$ENGINE/global/skills/aik/SKILL.md" ] || die "this release has no global skill file; nothing more was done."
  record_install_channel

  # ---- 1b. the engine's libraries (Word, Excel, PDF and HTML readers); a failure stops here, before the command is linked ----------
  if [ -f "$ENGINE/package-lock.json" ] && [ -f "$ENGINE/src/engine-deps.mjs" ]; then
    if [ "${AIK_SKIP_DEPS:-}" = "1" ] && [ "${AIK_TEST:-}" = "1" ]; then
      say "  ok  libraries=skipped (AIK_SKIP_DEPS with AIK_TEST)"
    else
      DEPS_OUT="$(node "$ENGINE/src/engine-deps.mjs" install 2>&1)" || DEPS_STATUS=$?
      if [ "${DEPS_STATUS:-0}" -eq 0 ]; then
        say "  ok  $DEPS_OUT"
      elif [ "${AIK_REQUIRE_DEPS:-}" = "1" ]; then
        die "the engine is in $ENGINE, but its document libraries could not be installed. $DEPS_OUT Nothing else was changed."
      else
        say "  warning: document libraries not installed ($DEPS_OUT)"
        say "  ok  engine installed without document libraries (ingest of .docx, .xlsx, .pdf, .html and .zip disabled until npm works)"
      fi
    fi
  fi

  # ---- 2. the command ---------------------------------------------------------------------------------------------
  mkdir -p "$BIN_DIR"
  ln -sfn "$ENGINE/bin/aik" "$SHIM"
  chmod +x "$ENGINE/bin/aik" 2>/dev/null || true
  say "  ok  command: $SHIM"
  if [ -n "$OLD_LINK" ]; then rm -f "$OLD_LINK"; say "  ok  removed the older link $OLD_LINK"; fi

  # ---- 3. the Cursor skill ----------------------------------------------------------------------------------------
  if [ "$ENGINE_ONLY" = "0" ]; then
    mkdir -p "$SKILL_DIR"
    cp "$ENGINE/global/skills/aik/SKILL.md" "$SKILL_DIR/SKILL.md.new.$$"
    mv "$SKILL_DIR/SKILL.md.new.$$" "$SKILL_DIR/SKILL.md"
    say "  ok  Cursor skill: $SKILL_DIR/SKILL.md"
    if [ -f "$ENGINE/src/globalskills.mjs" ]; then
      if SK_OUT="$(node "$ENGINE/src/globalskills.mjs" apply 2>/dev/null)"; then
        SK_N="$(printf '%s\n' "$SK_OUT" | grep -c 'skill=aik-[a-z0-9-]* action=\(installed\|updated\|unchanged\)' || true)"
        printf '%s\n' "$SK_OUT" | sed -n 's/^skill=\(aik-[a-z0-9-]*\) action=foreign$/\1/p' | while IFS= read -r _s; do
          say "  note: $SKILLS_DIR/$_s exists and is not an aik skill, so it was left alone (/$_s will not be available)"
        done
        say "  ok  Cursor commands: $SK_N /aik-<verb> commands in $SKILLS_DIR (they work from any folder)"
        printf '%s\n' "$SK_OUT" | grep '^target=' | while IFS= read -r _tl; do
          _tt="$(printf '%s' "$_tl" | sed -n 's/^target=\([a-z]*\) .*/\1/p')"
          _ta="$(printf '%s' "$_tl" | sed -n 's/^target=[a-z]* action=\([a-z-]*\) .*/\1/p')"
          _tc="$(printf '%s' "$_tl" | sed -n 's/^target=[a-z]* action=[a-z-]* count=\([0-9]*\) .*/\1/p')"
          _td="$(printf '%s' "$_tl" | sed -n 's/^.* dir=//p')"
          case "$_ta" in
            skipped)
              case "$_tt" in
                claude) _th="no ~/.claude folder" ;;
                codex) if [ -z "$CODEX_DIR" ]; then _th="CODEX_HOME is not an absolute path, so it is ignored"; else _th="no Codex home folder"; fi ;;
                antigravity) _th="no ~/.gemini folder" ;;
                *) _th="no folder for it" ;;
              esac
              say "  ok  agent commands ($_tt): skipped, $_th" ;;
            *) say "  ok  agent commands ($_tt): $_tc /aik commands in $_td" ;;
          esac
        done
        printf '%s\n' "$SK_OUT" | grep '^target_foreign=' | while IFS= read -r _fl; do
          _fs="$(printf '%s' "$_fl" | sed -n 's/^target_foreign=[a-z]* skill=\([^ ]*\) .*/\1/p')"
          _fd="$(printf '%s' "$_fl" | sed -n 's/^.* dir=//p')"
          say "  note: $_fd/$_fs exists and is not an aik skill, so it was left alone (/$_fs will not be available)"
        done
      else
        say "  note: the per-verb agent commands could not be installed; run: aik update"
      fi
    fi
    if [ -f "$ENGINE/src/globalrules.mjs" ]; then
      if RL_OUT="$(node "$ENGINE/src/globalrules.mjs" apply 2>/dev/null)"; then
        printf '%s\n' "$RL_OUT" | while IFS= read -r _l; do
          _t="$(printf '%s' "$_l" | sed -n 's/^rule=\([a-z]*\) .*/\1/p')"
          _a="$(printf '%s' "$_l" | sed -n 's/^rule=[a-z]* action=\([a-z-]*\) .*/\1/p')"
          _f="$(printf '%s' "$_l" | sed -n 's/^rule=[a-z]* action=[a-z-]* file=//p')"
          case "$_a" in
            installed|updated|unchanged) say "  ok  professional-work rule ($_t): $_f" ;;
            foreign) say "  note: $_f exists and is not the aik rule (or a safe file to edit), so it was left alone" ;;
            skipped)
              case "$_t" in
                claude) _h="no ~/.claude folder" ;;
                codex) if [ -z "$CODEX_DIR" ]; then _h="CODEX_HOME is not an absolute path, so it is ignored"; else _h="no Codex home folder"; fi ;;
                antigravity) _h="no ~/.gemini folder" ;;
                *) _h="no folder for it" ;;
              esac
              say "  ok  professional-work rule ($_t): skipped, $_h" ;;
            overridden) say "  note: $_f is ignored by Codex while a non-empty AGENTS.override.md exists next to it, so the rule was not written for Codex" ;;
            too-large) say "  note: $_f would pass 24 KiB with the aik block (Codex stops at 32 KiB combined with project files), so the rule was not written for Codex" ;;
          esac
        done
      else
        say "  note: the professional-work rule could not be installed; run: aik update"
      fi
    fi
  fi

  # ---- check it works, and that the shell will find it ----------------------------------------------------------
  INSTALLED="$(node "$ENGINE/bin/aik" --version 2>/dev/null)" || die "installed, but \`aik --version\` failed"
  say ""
  say "Installed aik $INSTALLED."
  ENGINE_BIN_REAL="$(real_path "$ENGINE/bin/aik")"
  say ""
  if [ "$BIN_ON_PATH" = "1" ]; then
    # This terminal's own PATH already has the folder: what `command -v aik` finds here is what the person will get.
    if [ "$(real_path "$(command -v aik 2>/dev/null || echo /nonexistent)")" = "$ENGINE_BIN_REAL" ]; then
      say "aik is ready. Try: aik --version"
    else
      say "aik was linked at $SHIM, but this terminal finds a different \`aik\`. Run \`hash -r\` (or open a new terminal) and check with: command -v aik"
    fi
  else
    PS_ACTION="manual"; PS_RELOAD=""; PS_LINE="export PATH=\"$BIN_DIR:\$PATH\""
    if [ "$NO_MODIFY" = "1" ]; then PS_ACTION="skipped"
    elif [ -f "$ENGINE/src/pathsetup.mjs" ]; then
      if PS_OUT="$(AIK_NO_MODIFY_PATH= node "$ENGINE/src/pathsetup.mjs" apply --bin-dir "$BIN_DIR" 2>/dev/null)"; then
        PS_ACTION="$(printf '%s\n' "$PS_OUT" | sed -n 's/^action=//p' | head -n 1)"
        PS_RELOAD="$(printf '%s\n' "$PS_OUT" | sed -n 's/^reload=//p' | head -n 1)"
        PS_LINE="$(printf '%s\n' "$PS_OUT" | sed -n 's/^line=//p' | head -n 1)"
        printf '%s\n' "$PS_OUT" | sed -n 's/^file=//p' | while IFS= read -r _f; do
          if [ "$PS_ACTION" = "added" ]; then say "  ok  PATH: added $BIN_DIR in $_f (one line, marked \"# added by aik installer\")"; else say "  ok  PATH: $_f already puts $BIN_DIR on your PATH"; fi
        done
      fi
    fi
    case "$PS_ACTION" in
      added|already)
        FRESH="$(fresh_shell_aik)"
        if [ -z "$PS_RELOAD" ]; then PS_RELOAD="exec \"\$SHELL\" -l"; fi
        if [ "$FRESH" = "found" ]; then
          say "A new terminal finds aik by itself. To use it in this terminal, run this one command:"
        elif [ "$FRESH" = "missing" ]; then
          say "I started a new $(basename "$SHELL") to check, and it did not find aik. This may be a startup-file order issue in your setup. Try this one command, then run: command -v aik"
        else
          say "To use aik in this terminal, run this one command (a new terminal will find it by itself):"
        fi
        say ""
        say "  $PS_RELOAD"
        ;;
      skipped)
        say "aik is not on your PATH yet. AIK_NO_MODIFY_PATH is set, so no startup file was edited. Add this line to your shell startup file, then open a new terminal:"
        say ""
        say "  $PS_LINE"
        ;;
      *)
        say "aik is not on your PATH yet, and I do not know how to edit the startup file of your shell ($(basename "${SHELL:-unknown}")). Add this line to it, then open a new terminal:"
        say ""
        say "  $PS_LINE"
        ;;
    esac
  fi
  say ""
  say "Next, for a team:"
  say "  aik init <team>-aik --team \"<Team>\"   create the team's workspace (skip if the team already has one: git clone it, then aik add <folder>)"
  say "  then run: aik status   (it says what to do next, each time; it works from any folder once the workspace is added)"
  say "Bringing material in is done here with aik ingest; the catch-up (/aik-onboard) is typed in Cursor, Claude Code, Codex or Antigravity chat, from any folder."
  say "In agent chat, /aik explains this and finds the workspace for you. Update later with: aik update"
}

say() { printf '%s\n' "$*"; }
die() { printf 'aik install: %s\n' "$*" >&2; exit 1; }

# The first folder from the candidate list that is on PATH, a directory and writable by this user (never sudo).
pick_bin_dir() {
  _list="${AIK_BIN_CANDIDATES:-/opt/homebrew/bin:/usr/local/bin:$HOME/bin:$HOME/.local/bin}"
  _picked=""
  _ifs="$IFS"; IFS=:; set -f
  for _d in $_list; do
    case "$_d" in /*) ;; *) continue ;; esac
    case ":$PATH:" in *":$_d:"*|*":$_d/:"*) ;; *) continue ;; esac
    if [ -d "$_d" ] && [ -w "$_d" ] && [ -x "$_d" ]; then _picked="$_d"; break; fi
  done
  IFS="$_ifs"; set +f
  printf '%s' "$_picked"
}

# Which startup file would get the PATH line, for the plan text only (src/pathsetup.mjs decides for real).
startup_hint() {
  case "$(basename "${SHELL:-}")" in
    zsh) printf '~/.zshrc' ;;
    bash) printf '~/.bash_profile or ~/.bashrc' ;;
    fish) printf '~/.config/fish/conf.d/aik.fish' ;;
    sh|dash|ksh|ash) printf '~/.profile' ;;
    *) printf 'none: your shell is not one the installer edits; it will print the line to add' ;;
  esac
}

# Start a fresh interactive shell of the user's kind, as a new terminal would, and ask it for `aik`. A login shell first
# (macOS Terminal opens those); for bash also a plain interactive one (most Linux terminals), which reads .bashrc only.
# Prints: found | missing | unknown (shell not checkable, or it took longer than ~10 seconds).
fresh_shell_aik() {
  _sh="${SHELL:-}"
  _flags="-ilc"
  case "$(basename "$_sh")" in zsh|fish) ;; bash) _flags="-ilc -ic" ;; *) printf unknown; return 0 ;; esac
  [ -x "$_sh" ] || { printf unknown; return 0; }
  _result="missing"
  for _f in $_flags; do
    _probe="$(probe_shell "$_sh" "$_f")"
    if [ "$_probe" = "found" ]; then _result="found"; break; fi
    if [ "$_probe" = "unknown" ]; then _result="unknown"; fi
  done
  printf '%s' "$_result"
}

probe_shell() {
  _out="$(mktemp "${TMPDIR:-/tmp}/aik-install.XXXXXX")"
  ( exec "$1" "$2" 'command -v aik' </dev/null >"$_out" 2>/dev/null ) &
  _pid=$!
  _n=0
  while kill -0 "$_pid" 2>/dev/null; do
    _n=$((_n + 1))
    if [ "$_n" -gt 50 ]; then kill "$_pid" 2>/dev/null || true; rm -f "$_out"; printf unknown; return 0; fi
    sleep 0.2
  done
  wait "$_pid" 2>/dev/null || true
  _found="$(tail -n 1 "$_out" 2>/dev/null || true)"
  rm -f "$_out"
  if [ -n "$_found" ] && [ "$(real_path "$_found")" = "$ENGINE_BIN_REAL" ]; then printf found; else printf missing; fi
}

# A directory is ours if it is an aik checkout.
is_our_engine() {
  [ -f "$1/package.json" ] && [ -f "$1/bin/aik" ] && node -e 'try{var p=require(process.argv[1]);process.exit(p&&p.name==="aik"?0:1)}catch(e){process.exit(1)}' "$1/package.json"
}

# A rule file is ours only if it is a regular file (not a link) carrying the aik marker: new | ours | foreign.
rule_state() {
  if [ -L "$1" ] || [ -e "$1" ]; then
    if [ -f "$1" ] && [ ! -L "$1" ] && grep -q 'aik-global-rule' "$1"; then echo ours; else echo foreign; fi
  else echo new; fi
}

# Codex's global file: skip (no home) is decided by the caller. overridden | foreign | ours | new for AGENTS.md in $1.
# ours = exactly one begin line then one end line; new = no aik marker at all (a block will be appended); anything else is foreign.
codex_rule_state() {
  _cf="$1/AGENTS.md"
  if [ -s "$1/AGENTS.override.md" ]; then echo overridden; return; fi
  if [ -L "$_cf" ]; then echo foreign; return; fi
  if [ ! -e "$_cf" ]; then echo new; return; fi
  if [ ! -f "$_cf" ]; then echo foreign; return; fi
  if [ -n "$(find "$_cf" -type f -links +1 2>/dev/null)" ]; then echo foreign; return; fi
  _any="$(grep -Ec 'aik-global-rule:(begin|end)' "$_cf" || true)"
  if [ "$_any" = "0" ]; then
    # no block yet: one is appended, unless the file alone is already past aik's 24 KiB limit (the exact check is made after install)
    if [ "$(wc -c < "$_cf" | tr -d ' ')" -gt 24576 ]; then echo toolarge; else echo new; fi
    return
  fi
  _b="$(grep -c '^[[:space:]]*<!-- aik-global-rule:begin professional-work -->[[:space:]]*$' "$_cf" || true)"
  _e="$(grep -c '^[[:space:]]*<!-- aik-global-rule:end -->[[:space:]]*$' "$_cf" || true)"
  _bl="$(grep -n 'aik-global-rule:begin' "$_cf" | head -n 1 | cut -d: -f1)"
  _el="$(grep -n 'aik-global-rule:end' "$_cf" | head -n 1 | cut -d: -f1)"
  if [ "$_any" = "2" ] && [ "$_b" = "1" ] && [ "$_e" = "1" ] && [ "$_bl" -lt "$_el" ]; then echo ours; else echo foreign; fi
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
  _err="$(mktemp "${TMPDIR:-/tmp}/aik-install.XXXXXX")"
  if GIT_TERMINAL_PROMPT=0 git -C "$_dir" "$@" 2>"$_err"; then rm -f "$_err"; return 0; fi
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if GIT_TERMINAL_PROMPT=0 git -C "$_dir" -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@" 2>"$_err"; then rm -f "$_err"; return 0; fi
  fi
  sed 's#\(https\{0,1\}://\)[^/@ ]*@#\1#g' "$_err" >&2; rm -f "$_err"
  return 1
}

git_clone() {
  _dest="$1"
  _err="$(mktemp "${TMPDIR:-/tmp}/aik-install.XXXXXX")"
  _branch="$VERSION"
  case "$VERSION" in main|master) _branch="$VERSION" ;; v*) _branch="$VERSION" ;; esac
  if GIT_TERMINAL_PROMPT=0 git -c advice.detachedHead=false clone --quiet --branch "$_branch" -- "$REPO_URL" "$_dest" 2>"$_err"; then rm -f "$_err"; return 0; fi
  rm -rf "$_dest"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if GIT_TERMINAL_PROMPT=0 git -c advice.detachedHead=false -c credential.helper= -c 'credential.helper=!gh auth git-credential' clone --quiet --branch "$_branch" -- "$REPO_URL" "$_dest" 2>"$_err"; then rm -f "$_err"; return 0; fi
    rm -rf "$_dest"
  fi
  sed 's#\(https\{0,1\}://\)[^/@ ]*@#\1#g' "$_err" >&2; rm -f "$_err"
  return 1
}

# Checkout VERSION in an engine dir: with AIK_INSTALL_SOURCE and matching package versions, the source HEAD (main tip);
# otherwise the release tag when it exists.
engine_checkout_version() {
  _dir="$1"
  case "$VERSION" in main|master)
    if git -C "$_dir" show-ref --verify --quiet "refs/heads/$VERSION"; then
      git -C "$_dir" checkout --quiet "$VERSION"
      return 0
    fi
    if git -C "$_dir" show-ref --verify --quiet "refs/remotes/origin/$VERSION"; then
      git -C "$_dir" checkout --quiet -B "$VERSION" "origin/$VERSION"
      return 0
    fi
    return 1
    ;;
  esac
  if [ -n "${INSTALL_SOURCE:-}" ]; then
    _src_ver="$(node -p 'require(process.argv[1]).version' "$INSTALL_SOURCE/package.json" 2>/dev/null || echo '')"
    if [ "v$_src_ver" = "$VERSION" ]; then
      _rev="$(git -C "$INSTALL_SOURCE" rev-parse HEAD 2>/dev/null)" || return 1
      git -C "$_dir" checkout --quiet --detach "$_rev"
      return 0
    fi
  fi
  if git -C "$_dir" rev-parse --verify --quiet "refs/tags/$VERSION^{commit}" >/dev/null 2>&1; then
    git -C "$_dir" checkout --quiet --detach "refs/tags/$VERSION"
    return 0
  fi
  return 1
}

record_install_channel() {
  _ch="${AIK_INSTALL_CHANNEL:-}"
  if [ -z "$_ch" ]; then
    case "$VERSION" in main|master) _ch=main ;; *) _ch=release ;; esac
  fi
  [ -d "$ENGINE" ] || return 0
  ( cd "$ENGINE" && AIK_HOME="$AIK_HOME" ENGINE="$ENGINE" INSTALL_SOURCE="${INSTALL_SOURCE:-}" AIK_INSTALL_CHANNEL="$_ch" VERSION="$VERSION" \
    node --input-type=module -e "
import { spawnSync } from 'node:child_process';
import { writeInstallChannel } from './src/update-state.mjs';
const commit = spawnSync('git', ['-C', process.env.ENGINE, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
if (!commit) process.exit(0);
writeInstallChannel(process.env.AIK_HOME, {
  channel: process.env.AIK_INSTALL_CHANNEL || 'release',
  sourceDir: process.env.INSTALL_SOURCE || undefined,
  engineCommit: commit,
  ...(process.env.AIK_INSTALL_CHANNEL === 'release' ? { releaseTag: process.env.VERSION } : {}),
});
" ) 2>/dev/null || true
}

git_clone_local() {
  _dest="$1"
  rm -rf "$_dest"
  if ! GIT_TERMINAL_PROMPT=0 git -c advice.detachedHead=false clone --quiet --local --no-hardlinks -- "$INSTALL_SOURCE" "$_dest" 2>/dev/null; then
    rm -rf "$_dest"
    return 1
  fi
  engine_checkout_version "$_dest"
}

main "$@"
