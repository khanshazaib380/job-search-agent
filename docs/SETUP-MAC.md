# Setup on a new Mac (from nothing installed)

About 60–90 minutes. Every command runs in the **VS Code terminal** once VS
Code is installed (step 2). Before that, use the Terminal app
(Cmd+Space, type "Terminal", Enter).

You need: your Mac password (for installers), a GitHub account, a Claude Pro
or Max plan.

Copy each command exactly; run them one at a time.

**Shortcut: let Claude do it.** Only two things need you: install Claude Code
and clone the repo (below), then Claude installs the rest and asks you about
your CV and situation. Everything it does is written in the repo's `CLAUDE.md`.

```bash
curl -fsSL https://claude.ai/install.sh | bash
# if "claude: command not found" afterwards:
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
xcode-select --install     # gives you git; click Install in the pop-up
mkdir -p ~/code && git clone https://github.com/khanshazaib380/job-search-agent.git ~/code/job-search-agent
cd ~/code/job-search-agent
claude
```

Log in with your Claude account when asked, then type: **set me up**. Claude
asks you to run two commands yourself (`gh auth login` and the Homebrew
installer, which needs your Mac password). If you prefer to do it by hand,
follow the steps below instead.

---

## 1. Homebrew (the Mac package installer)

Check whether it already works:

```bash
brew --version
```

If you see a version number, skip to step 2. Otherwise install it:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

It asks for your Mac password and installs Apple's Command Line Tools (which
include git) along the way. When it finishes it prints two "Next steps"
commands; on an Apple Silicon Mac they are:

```bash
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
eval "$(/opt/homebrew/bin/brew shellenv)"
brew --version
```

## 2. VS Code

```bash
brew install --cask visual-studio-code
```

Open VS Code, press **Cmd+Shift+P**, type `shell command`, choose
**Shell Command: Install 'code' command in PATH**.

Open the built-in terminal with **Ctrl+`** (the key left of 1). Use this
terminal for everything below.

## 3. Git and the GitHub CLI

```bash
brew install git gh
git config --global user.name "Your Name"
git config --global user.email "YOUR-ID+your-username@users.noreply.github.com"
git config --global init.defaultBranch main
```

For the email, use your private GitHub address: github.com → Settings → Emails
→ tick "Keep my email addresses private" and copy the `@users.noreply.github.com`
address shown there. That keeps your real email out of every commit.

Log in to GitHub:

```bash
gh auth login
```

Answer: **GitHub.com** → **HTTPS** → **Yes** (authenticate Git) → **Login with
a web browser**, then paste the code in the browser. Check:

```bash
gh auth status
```

## 4. nvm and Node.js

nvm lets you install several Node versions and switch between them without
reinstalling anything.

```bash
touch ~/.zshrc
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash
```

**Close the terminal and open a new one** (the trash-can icon, then Ctrl+`),
then:

```bash
nvm --version
nvm install 24
nvm alias default 24
node -v
```

Switching versions later:

| You want | Command |
| --- | --- |
| See installed versions | `nvm ls` |
| Add another version | `nvm install 26` |
| Use it in this terminal | `nvm use 26` |
| Make it the default for new terminals | `nvm alias default 26` |
| Use the version a project asks for (`.nvmrc`) | `nvm use` (inside the project folder) |

The `jobs` scripts always switch to the version in this repo's `.nvmrc`
themselves, so your default can be anything.

## 5. Claude Code

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

If the next command says "command not found", run
`echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`, then open a new terminal.

```bash
claude --version
claude
```

Inside Claude, log in with your **Claude account** (the Pro plan), then type
`/exit`.

Important: if your terminal has an `ANTHROPIC_API_KEY` variable, Claude Code
bills that API key instead of your plan. Check with `echo $ANTHROPIC_API_KEY`;
it should print an empty line.

Optional: in VS Code's Extensions panel, install **Claude Code** (by
Anthropic) to use Claude in a side panel too. The terminal works fine alone.

## 6. Get the project

Keep the repo out of Documents, Desktop and Downloads: macOS blocks scheduled
jobs there, and iCloud would sync hundreds of MB of packages.

```bash
mkdir -p ~/code
gh repo clone khanshazaib380/job-search-agent ~/code/job-search-agent
cd ~/code/job-search-agent
```

The repo is public, so no invite is needed. You only read it; `engine/` and
`my-data/` are created on your Mac and never go into it. Skip the rest of this
step and go to step 7.

**Only if you want your own private copy of the repo** (you will not need this
for normal use): unzip `job-search-agent.zip` into `~/code/` instead, so you have
`~/code/job-search-agent/jobs`. Then:

```bash
cd ~/code/job-search-agent
code .
git init
git add .
git commit -m "Initial setup"
gh repo create job-search-agent --private --source=. --remote=origin --push
```

On github.com the repo must show the **Private** label. `engine/` and
`my-data/` are ignored, so your CV never goes into this repo.

On another Mac, clone your own copy instead:

```bash
gh repo clone YOUR-USERNAME/job-search-agent ~/code/job-search-agent
cd ~/code/job-search-agent
```

## 7. Run the setup script

```bash
./jobs setup
```

It checks your tools, switches to the Node version in `.nvmrc`, downloads the
engine at the pinned version, installs packages and the PDF browser, creates
`my-data/` from the starter files, connects Claude Code's browser tool
(answer **Y**), and runs a health check. Running it again later is safe.

## 8. First run with Claude

Copy your three CV PDFs into `my-data/documents/`, then follow
**[FIRST-RUN.md](FIRST-RUN.md)**.

## 9. Automation and backup

```bash
./jobs schedule          # job scan every weekday at 07:30 (free)
./jobs backup            # creates the private repo "job-search-data" for my-data/
```

Run `./jobs backup` again whenever you want to save your data (once a week is
plenty).

Done. The daily routine is in **[DAILY.md](DAILY.md)**.
