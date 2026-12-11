# Contributors

## Vishnuraj D — [@vi5hnuraj](https://github.com/vi5hnuraj)

Project owner and main author. Built the `AevumPay` escrow contract, the policy
gate, wallet-signature auth, the order lifecycle, approvals and refunds, the
webhooks, the SDK with its CLI and MCP server, the web app, the deploy scripts
and the live Aevum deployment.

## Aagneye Syam — [@aagneye](https://github.com/aagneye)

Contributor. Made `dev:local` start on Windows, set up the Cloudflare D1 database
and `PUBLIC_BASE_URL` for the deployed Worker, and moved the SDK, the CLI and the
UI from the old chain names to Aevum.

## How to contribute

1. Fork the repo and make a branch.
2. Run `npm install`, then `npm run check` before you open a pull request.
3. Keep the rules on-chain and in the server in step. If you add a cap, add it in
   both places and add a test for each.

Report a security issue privately to the maintainer instead of opening a public
issue.
