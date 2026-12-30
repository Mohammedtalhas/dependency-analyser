# Dependency Analyser

See what is installed, which packages have several versions, and why each one is there.

Everything runs in your browser. Files are never uploaded.

## Use it

```bash
npm install
npm run dev      # then drop a file on the page, or click "Sample"
npm test
npm run build
```

## What to open

- npm: `package-lock.json` (lockfile versions 1, 2 and 3)
- Flutter and Dart: the output of `dart pub deps --json`
- Flutter and Dart, basic: `pubspec.lock`. It does not record which package needs which.

Yarn and pnpm lockfiles are not supported yet.

## What it shows

- The chain that explains why each package is installed
- How many extra packages each of your dependencies brings with it
- Several versions of one package, deprecated packages, install scripts, git sources and overrides
- Licences, as stated in the lockfile

It does not check for known security vulnerabilities; use `npm audit` for that.

## Analytics

Production builds can use Google Analytics 4 (`VITE_GA_ID` in `.env.production`; leave it empty to turn it off). It loads
only after a visitor accepts, and never receives file names or contents.

## Deploy

`npm run deploy` builds the site and pushes it to the `gh-pages` branch.

Feedback: [talha5189s@gmail.com](mailto:talha5189s@gmail.com)

## Licence

[MIT](LICENSE)
