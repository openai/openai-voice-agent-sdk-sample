# Reporting a security issue

Please report suspected vulnerabilities privately through OpenAI's
[coordinated vulnerability disclosure process](https://openai.com/policies/coordinated-vulnerability-disclosure-policy).
Include the commit, the impact and steps to reproduce with synthetic data.
Keep vulnerability details out of public issues and pull requests. Remove
credentials, conversations, audio and personal information from any logs.

## Running the sample

Keep the API key on the server. Never use a `NEXT_PUBLIC_` variable for a
secret. Use a separate project with limited permissions and monitor usage.

This sample is intended for local use. Anyone who can reach an unprotected
WebSocket can potentially use your API quota. Bind the services to loopback
and avoid exposing the development servers through a tunnel. Before deploying,
add authentication, authorization, rate and spending limits, and TLS. Treat
browser messages, model output and tool arguments as untrusted. Require
server-side authorization and confirmation before connecting the example
refund tool to real accounts.
