# Repository protection

Goal: nothing reaches `main` without the owner's approval, and every change is built and tested first.

## Already in the repository (files)

| File | What it does |
|---|---|
| `.github/CODEOWNERS` | Makes @madhurmishra9 the required reviewer for every file |
| `.github/rulesets/protect-main.json` | The protection rules for `main`, ready to import (step 1) |
| `.github/dependabot.yml` | Weekly dependency and security update pull requests |
| `.github/workflows/codeql.yml` | GitHub code scanning on every pull request and weekly |
| `SECURITY.md` | How to report a vulnerability privately |
| All workflows | Run with read-only permissions by default |

## Settings only the owner can change (about 5 minutes)

Automated tools are not allowed to change these, so they have to be set on github.com.

### 1. Protect `main` (import the ruleset)

1. Download the rules file: open `.github/rulesets/protect-main.json` on GitHub, then **Download raw file**.
2. Go to **Settings › Rules › Rulesets › New ruleset ▾ › Import a ruleset** and pick that file.
3. Check that **Enforcement status** is **Active**, then click **Create**.

What it enforces on `main`:

- **No direct pushes.** Every change must come through a pull request.
- **1 approval from the code owner (you).** New commits dismiss earlier approvals, and the latest push must be approved by someone other than its pusher.
- **All conversations resolved** before merging.
- **Required checks:** Android build, iOS build, Desktop (win, mac, linux), Web tests (every tool, offline) and CodeQL. The branch must also be up to date with `main`.
- **No force-pushes, no deleting `main`,** and linear history (squash or rebase merges only).
- **Bypass:** only the repository admin role, and only when merging a pull request. GitHub won't let you approve your own pull request, so for PRs you open (or that Claude opens using your account) you tick **"Merge without waiting for requirements"** to merge. That tick is your approval.

### 2. Code security

**Settings › Code security**, turn on:

- **Private vulnerability reporting**
- **Dependabot alerts** and **Dependabot security updates**
- **Secret scanning** and **Push protection** (usually on already for public repos)
- Leave CodeQL "Default setup" **off**, because the workflow above already runs CodeQL.

### 3. Actions

**Settings › Actions › General**:

- Fork pull request workflows: **Require approval for all external contributors**
- Workflow permissions: **Read repository contents and packages permissions**
- **Untick** "Allow GitHub Actions to create and approve pull requests"

### 4. General

**Settings › General › Pull Requests**:

- **Untick** "Allow merge commits" (keeps the linear history the ruleset requires)
- **Tick** "Automatically delete head branches"

### 5. Your account

- Turn on **two-factor authentication** (github.com › Settings › Password and authentication). Anyone who gets into your account can approve as you.

## An honest limit

Claude's GitHub access in these sessions uses **your account**. Rules apply to everyone, so Claude can't push to `main` or force-push. But GitHub can't distinguish Claude's actions from yours, so an admin bypass that works for you also works for Claude. Claude's own rule is that it never merges pull requests or approves them on your behalf. To make that technically impossible as well, remove Claude's write access to this repo: github.com › Settings › Applications › Installed GitHub Apps › Claude › Configure, then remove this repository or set it to read-only.
