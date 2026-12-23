#!/bin/sh
# Build the site and replace the gh-pages branch with it. Run from a clean checkout after npm test.
set -e
npm run build
touch dist/.nojekyll
tree=$(GIT_INDEX_FILE=$(mktemp -u) sh -c 'git --work-tree=dist add -A -f . && git write-tree')
commit=$(git commit-tree "$tree" -m "Site for $(node -p "require('./package.json').version"), built from $(git rev-parse --short HEAD)")
git push -f origin "$commit":refs/heads/gh-pages
