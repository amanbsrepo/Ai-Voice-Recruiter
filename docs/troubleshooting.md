# Troubleshooting

- **Dashboard asks for configuration.** Use the [offline development command](../README.md#run-the-demo-locally) or configure an authorized isolated Supabase project. Offline data is tied to the current browser profile and origin.
- **Interview link returns not found or expired.** Ask the recruiter to issue a new single-use invitation. Old live UUID-only links are obsolete. Offline links created in a browser require the same profile and origin.
- **Resume has little or no text.** Paste the resume text or provide a text-based PDF, DOCX, TXT, or Markdown file within the documented limits.
- **Voice is unavailable or times out.** Use the mock flag for the synthetic workflow. An authorized live test must have a Vapi browser key and microphone permission.
- **Call ended without observations.** Live candidate submission is held until a verified session and trusted transcript source are available. The offline flow reports whether demo observations were saved.
- **Database operations are denied.** Review the relevant ownership and policy setup in an isolated database. See the [migrations and integration tests](database-security.md). Legacy records with no verified owner are quarantined.
