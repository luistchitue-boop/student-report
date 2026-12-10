This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## AI proofreading for reports

Set `AI_GATEWAY_API_KEY` in the server environment to enable automatic proofreading of coordinator weekly observations before PDF reports are generated and AI-assisted interactive presentation creation for coordinators. The default model is `google/gemini-2.5-flash-lite`; set `AI_GATEWAY_MODEL` to use another chat model available in Vercel AI Gateway.

Proofreading is limited to spelling, accents, grammar, punctuation, and capitalization. If the gateway is unavailable, the original observation is used.

School administrators can enable **Apresentações** for selected coordinators on the school administration page. Only selected coordinators can use the feature in that active school. They can create and save lesson plans, add URL and uploaded-file resources, then select a saved lesson before choosing a subject template and creating a GSAP presentation. Lesson plans and uploaded-file metadata are stored per school and coordinator. Uploaded Blob files use public, unlisted URLs; anyone with a direct URL can access them, so do not upload sensitive personal data. Generated slide edits remain in the current browser session; review AI-generated content before class.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

Production Vercel deployments automatically run pending Prisma migrations against the production `DATABASE_URL` before building. A migration failure stops the deployment. Enable **Access to System Environment Variables** in Vercel so `VERCEL_ENV` is available, set `DATABASE_URL` for the production environment, and ensure the project uses the repository's build command (not a dashboard override). Preview and development Vercel builds do not run migrations; use a separate database for previews. Local `npm run build` also does not migrate.

Migrations run before the new application is built, so they can be applied even if the build later fails; database changes are not automatically rolled back on a failed deployment or app rollback. Maintain verified backups, rehearse migrations on a disposable copy before pushing, and use backward-compatible expand/contract migrations while old application instances may still be running. Never use `prisma db push` or seed scripts to deploy production schema changes.

## Multi-school rollout

The schema includes school memberships and assigns existing classes, activity logs, weekly closures, and users to the legacy school in a forward migration. Production Vercel builds apply pending migrations automatically as described above; for other deployment environments, apply them as an explicit deployment step with `npm run db:deploy` after taking and verifying a restorable backup and rehearsing the migrations on a disposable copy.

After the migration, existing users keep their current login and receive a membership in the legacy school. School administrators can add schools from the application and switch only between schools where they have a membership. Creating a school does not copy any student, class, or report data. Public guardian lookup requires choosing a school, and the seed script requires explicit `SEED_SCHOOL_ID`, `SEED_COORDINATOR_EMAIL`, and `SEED_COORDINATOR_PASSWORD` values; it never resets an existing account's password.

## Academic years

Administrators and Direção can switch their own session between 2026/2027, 2027/2028, 2028/2029, and 2029/2030 from the header. Each class belongs to one academic year, and the selected year scopes their class, roster, assignment, and reporting views. Coordinators keep access to their assigned classes in open years; turmas in closed years are hidden from their class lists and profile lookups. Under Administration → Fecho de períodos, admins can close or reopen the selected school year. A closed year blocks record, roster, student, parent, class-setup, assignment, and report writes for its turmas through server-side checks; existing data remains available to Admin and Direção for reading and is not deleted. The migration assigns every existing class and weekly closure to 2026/2027 without moving, copying, or deleting any student or academic records. Creating a class in another year starts a separate class roster; cross-year student transfers are intentionally unavailable so existing records cannot silently follow a student into another year. Apply the academic-year and closure migrations with the regular database migration deployment process before deploying the application version that uses them.

In Documentos, only administrators can upload a PDF roster (up to 4 MB and 30 pages) and review the detected order before saving it for the turma's documents. Direção can still access and generate documents but cannot change roster ordering. The PDF must have selectable text, with one full student name per line; scanned images are not supported. Numbered turma listings with additional status, birth date and gender columns are supported. Active students marked MATRICULADO must match exactly once and numbered unmatched or ambiguous lines must be resolved; rows whose ESTADO is not MATRICULADO are ignored in the imported order. Recognized inactive students are also shown as ignored when reviewing an uploaded roster. Roster-based generated documents include active and inactive students in the turma's saved order, marking inactive students as “Inactivo”. Spreadsheet imports do not reorder existing students; newly imported students are appended in file order when a document order exists. Documents without a saved order remain alphabetical.

### School activation codes

School creation requires a single-use activation code in addition to the signed-in school-admin role. Generate one with `npm run school:license`, then add it to the server's `SCHOOL_CREATION_CODES` environment variable in Vercel (multiple codes may be comma- or newline-separated). Give each code to one customer and remove it from the environment after it is redeemed. The application stores only a SHA-256 hash of redeemed codes and enforces one-time use in the same database transaction that creates the school. Do not commit generated codes or put them in `NEXT_PUBLIC_*` variables. Apply the single-use-code migration before enabling code redemption.
