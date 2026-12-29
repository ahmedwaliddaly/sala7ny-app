# Rehearsal: Sala7ny on a real Supabase project

This is a checklist for trying the finished app on a new, **empty** Supabase project called `sala7ny-test`. You don't need to know databases. Do the steps in order and tick them off.

**Rules**

- Use only `sala7ny-test`, and only made-up people and your own email addresses.
- Never send anybody a password, a secret key, a `.env` file or a QR code. Not to me either.
- If you see something else than "You must see", stop there. Do what "If not" says before you go on.
- Menu names come from Supabase's docs and can move. If you can't find one, search for the name in the dashboard. Names marked * could not be checked.

**What you can do now**

| Mark | Needs | Steps |
|---|---|---|
| 🟢 | Nothing. Do these first | 1 to 23 |
| 🌐 | A web address (domain) | 24, 25, 29, 30, 31 |
| ✉️ | An email provider, and a domain to send from | 26, 27, 28 |
| ☎️ | Your support number | 32 |

You run the app on your laptop for steps 1 to 23, so you don't need a domain yet.

---

## Part 1. The database 🟢

**1. Make the project**
- [ ] **Where:** [supabase.com](https://supabase.com), **New project**.
- **Do:** name it `sala7ny-test`. Pick a region in Europe. Save the database password in your password manager. Then turn on two-step sign-in for your own Supabase account, in your account settings.
- **You must see:** the page of the project, without "setting up".
- **If not:** wait 5 minutes and reload.

**2. Keep new tables closed**
- [ ] **Where:** **Integrations > Data API > Settings**.
- **Do:** turn **off** "Automatically expose new tables". Save.
- **You must see:** the switch is still off after you reload the page.
- **If not:** go on. Step 6 finds out whether it matters.

**3. Turn on Cron and pg_net**
- [ ] **Where:** **Integrations > Cron**, then **Database > Extensions**.
- **Do:** turn on Cron. In Extensions, search for `pg_net` and turn it on.
- **You must see:** both are on.
- **If not:** send me the red text. You can still do step 4.

**4. Run the 17 files**
- [ ] **Where:** **SQL Editor**, a new query for each file.
- **Paste:** the whole text of each file in `supabase/migrations/`, in the order of the names, from `...000001` to `...000017`. Press **Run** after each one. If the editor warns about a "destructive" query or about row level security*, choose to run it: file 02 turns that on.
- **You must see:** "Success" after every file.
- **If not:** stop at the first red text and send it to me. Don't skip a file, and don't run one twice. Never run a file from `supabase/undo/`.

**5. Start the jobs**
- [ ] **Where:** **SQL Editor**.
- **Paste:** `select private.schedule_jobs();`
- **You must see:** a line that starts with "Scheduled:".
- **If not:** "NOTHING IS SCHEDULED" means Cron is off. Do step 3, then this one again.

**6. Check the database**
- [ ] **Where:** **SQL Editor**.
- **Paste:** the whole file `supabase/checks/after_migrations.sql`. It only reads, and it shows no personal data.
- **You must see:** 14 lines, and **OK** on each.
- **If not:** use this table. Lines 2 to 11 are about safety, so don't go on while one of them says PROBLEM.

  | Line | What to do |
  |---|---|
  | 1, 9, 11, 12 | A file is missing. Compare with your list in step 4, and tell me which one |
  | 2 to 8, 10 | Send me the line. The "What" column names the table or function, never a person. If the only name is `rls_auto_enable`*, it is Supabase's own helper: tell me, and go on |
  | 13 | Do steps 3 and 5 again |
  | 14 | Turn on `pg_net` (step 3) |

**7. Check that the jobs really run**
- [ ] **Where:** **SQL Editor**, 15 minutes after step 5.
- **Paste:**
  ```sql
  select jobname, status, return_message, start_time
  from cron.job_run_details d join cron.job j using (jobid)
  order by start_time desc limit 20;
  ```
- **You must see:** four names (`sala7ny-daily`, `sala7ny-expire`, `sala7ny-send`, `sala7ny-timed`), all "succeeded".
- **If not:** send me the lines that say "failed".

**8. Write down the version**
- [ ] **Where:** **SQL Editor**.
- **Paste:** `select version();`
- **You must see:** "PostgreSQL 17".
- **If not:** another number is not an error, but tell me. Our tests ran on 17.

---

## Part 2. The sign-in settings 🟢

**9. Email and password**
- [ ] **Where:** **Authentication > Sign In / Providers > Email**.
- **Do:** set these and save.

  | Setting | Value |
  |---|---|
  | Email | On |
  | **Confirm email** | **On, always** |
  | **Require current password when changing password** | **On** |
  | Minimum password length | 8 |
  | Email OTP expiration | 3600 |

- **You must see:** the same values after you reload the page.
- **If not:** save again. Don't go on while one of the two bold ones is off.

**10. The addresses**
- [ ] **Where:** **Authentication > URL Configuration**.
- **Do:** Site URL: `http://localhost:5173/index.html`. Redirect URLs, two lines: `http://localhost:5173/index.html` and `http://localhost:5173/app.html`. No `*`.
- **You must see:** exactly these three.
- **If not:** correct them. A wrong address sends people to the wrong page.

**11. No emails in the audit log**
- [ ] **Where:** **Authentication > Audit Logs**.
- **Do:** turn **off** "Write audit logs to the database".
- **You must see:** the switch is off.
- **If not:** go on, and tell me.

---

## Part 3. The app and the first admin 🟢

**12. Connect the app on your laptop**
- [ ] **Where:** **Settings > API Keys**, and the project folder on your laptop.
- **Do:** copy `.env.example` to a new file `.env.local`. Fill in `VITE_SUPABASE_URL` with the Project URL and `VITE_SUPABASE_ANON_KEY` with the **publishable** key. Leave the other two empty. Never use a key called "secret" or "service_role". Then run `npm run dev` and open `http://localhost:5173`.
- **You must see:** the website, **without** the bar that says it is a demo.
- **If not:** stop `npm run dev` with Ctrl+C and start it again. It reads the file only when it starts.

**13. Make the first admin, and set up the code at once**
- [ ] ⚠️ Do all of this **without a break**. Until the code is set up, the first person who has the password could set up *their* phone.
- **Where:** **Authentication > Users**, **Add user**, then **SQL Editor**, then the app.
- **Do:**
  1. Install an authenticator app on your phone, such as Google Authenticator. Set the time on the phone to automatic.
  2. Add a user with an email of yours that no center uses, and a long, new password. Turn on "Auto confirm user"*.
  3. In the SQL Editor: `select private.make_admin('your-admin-email');`
  4. **Right away** open `http://localhost:5173/#/admin` and sign in. Press "Show the QR code", scan it, type the 6 digits.
- **You must see:** at 3, your email and `admin`. At 4, "Protect the admin page", and after the digits the admin page.
- **If not:**
  - It asks for a code before you ever scanned one: somebody else set up a phone. Do step 16 now, and use a new password.
  - "This code is wrong": wait for the next code. Check the automatic time on the phone.
  - The admin page says "Not allowed": tell me, and don't go on.

**14. The code is really needed**
- [ ] **Where:** the app, in a private window. Then **SQL Editor**.
- **Do:** sign in at `/#/admin` with the password only, and stop at "Enter your code". Reload the page. Type a wrong code. Then paste this in the SQL Editor, with your admin email. It asks for the numbers of the platform as an admin who typed only a password, and changes nothing:
  ```sql
  -- rehearsal: password only
  do $$
  declare v_admin uuid := (select id from auth.users where email = 'your-admin-email');
  begin
    if v_admin is null then raise exception 'No account uses this email. Correct it and run this again'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    perform set_config('role', 'authenticated', true);
    perform * from public.platform_stats();
    raise exception 'PROBLEM: the password alone was enough';
  end $$;
  ```
- **You must see:** in the app nothing but the question for the code, also after the reload, and "This code is wrong or too old". In the SQL Editor a **red error that says "Not allowed"**. Here, red is right.
- **If not:** "PROBLEM" means that file 17 is missing. Run step 6 again and send me the result.

**15. You stay signed in with the code**
- [ ] **Where:** the app.
- **Do:** leave the admin page open for more than 1 hour. Then reload it.
- **You must see:** the admin page, without a question for the code.
- **If not:** if it asks for the code each hour, it is still safe, but tell me.

**16. Practice: the phone is lost**
- [ ] **Where:** **Authentication > Users**, the admin's row. The full rules are in section I of `docs/DATABASE-PLAN.md`, "Lost phone".
- **Do:** use the button that removes the MFA factors*. If there is none, run this in the SQL Editor, with the email of the admin:
  ```sql
  -- rehearsal: lost phone
  delete from auth.sessions where user_id = (select id from auth.users where email = 'your-admin-email');
  delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'your-admin-email');
  ```
  Then sign in again **right away** and set up a new code. Delete the old one in your authenticator app.
- **You must see:** "Protect the admin page" with a new QR code. The old code no longer works.
- **If not:** "permission denied" means that Supabase doesn't allow it this way. Send me the text and use the button.

**17. Change the admin password**
- [ ] **Where:** the bottom of the admin page, "Change password".
- **Do:** first type a wrong current password, then the right one.
- **You must see:** "The password is wrong." Then "Your password was changed.", and you stay on the admin page.
- **If not:** tell me the exact text.

---

## Part 4. A center and a customer 🟢

**18. A center signs up, with a real email**
- [ ] **Where:** `http://localhost:5173/#/signin?as=center`.
- **Do:** sign up with **the email of your Supabase account**. Before step 26, Supabase sends emails only to your own team, and only 2 an hour. Open the email and press its link.
- **You must see:** "Check your email", then an email within a few minutes. For now it is Supabase's own plain email, and its link opens our website. **Sign in with your password** there. Then fill in the profile, a service with a price, and the free spots.
- **If not:** no email after 10 minutes: look in spam, then in **Authentication > Logs***. If the link signs you in by itself, without a password, tell me: it must not.

**19. The admin approves it, and a customer books**
- [ ] **Where:** the admin page. Then **Authentication > Users > Add user**. Then `http://localhost:5173/app.html`.
- **Do:** approve the center. Add a user for the customer with "Auto confirm user"*, sign in with it in the customer app, add your name and a mobile number in your account, add a car, and book. Use a second browser for the center, accept the booking, and suggest another time for a second one.
- **You must see:** the request shows at the center within 30 seconds without a reload. The customer sees the answer the same way. Phone and car show at the center only after it accepts.
- **If not:** note the page and the text, and tell me.

**20. Three sign-ins side by side, and two devices**
- [ ] **Where:** one browser with the customer app, the center and the admin page in three tabs.
- **Do:** sign out of the center only. Then sign in as the customer in a second browser, and change the customer's password in the first.
- **You must see:** the other two stay signed in. The second browser is signed out within an hour.
- **If not:** tell me which one was signed out, or stayed in.

**21. Delete the customer, close the center**
- [ ] **Where:** the customer's account page, then the admin page, then **Authentication > Users**.
- **Do:** first cancel or finish the open bookings. Delete the customer's account. Suspend the center and then close it for good: it asks for your password and the 6 digits.
- **You must see:** both emails are gone from **Authentication > Users**. The admin stays signed in.
- **If not:** "permission denied" is the most important answer of this rehearsal: send it to me. If the admin was signed out, tell me too.

**22. Too many tries, and many at once**
- [ ] **Where:** the sign-in page and the code page, in a private window.
- **Do:** press "Sign in" quickly with a wrong password, about 40 times. Later do the same with a wrong 6-digit code. Then open the customer app in 5 to 10 tabs at once.
- **You must see:** at some point "Too many tries. Wait a minute and try again." All tabs load.
- **If not:** if you can go on forever, look at **Authentication > Rate Limits** and send me the numbers. This is not a real test of heavy use: only real use shows that.

---

## Part 5. The security check (CAPTCHA), with test keys 🟢

**The order matters: first the app, then Supabase.** The other way round, nobody can sign in. If that happens, turn the switch in Supabase off again and everything works as before.

**23. Try it with Cloudflare's public test keys**
- [ ] **Where:** `.env.local`, then **Authentication > Attack Protection***, "Enable CAPTCHA protection" (the docs also call the page "Bot and Abuse Protection").
- **Do:**
  1. In `.env.local`: `VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA`. Start `npm run dev` again and look at the sign-in page.
  2. **Only when you see the check there:** in Supabase turn it on, choose Turnstile, and paste the test secret `1x0000000000000000000000000000000AA`.
  3. Sign in with a wrong password, then with the right one. Try "Forgot password?", change a password, delete an account and close a center. Sign in as the admin. Steps 19 and 21 used up your customer and your center, so add new ones first, as in step 19.
  4. Change the secret in Supabase to `2x0000000000000000000000000000000AA`, which refuses everything. Try to sign in.
  5. Put the first secret back. For the last test, remove the line in `.env.local`, start again, and try to sign in.
  6. Turn the CAPTCHA in Supabase **off** again until step 29.
- **You must see:** at 1, a box that says it is for testing only. At 3, everything works, and nothing you typed gets lost. At 4 and 5, "The security check didn't go through. Try again."
- **If not:** if step 4 or 5 lets you in, the check is not on in Supabase: save again.
- These four values are public and made for tests. They protect nothing, so never use them on the real project.

---

## Part 6. A web address 🌐

**24. Put the test app on the web**
- [ ] **Where:** your host (Vercel, Netlify or another), and **Authentication > URL Configuration**.
- **Do:** build command `npm run build`, folder `dist`, and the same values as in `.env.local`, without the test key. In Supabase set the Site URL to `https://YOUR-DOMAIN/index.html` and add `https://YOUR-DOMAIN/index.html` and `https://YOUR-DOMAIN/app.html` to the Redirect URLs. Keep the two `localhost` lines while you test.
- **You must see:** the website and `/app.html` on your phone, and you can sign in.
- **If not:** a white page usually means that the two values are missing at the host. Add them and publish again.

**25. On real phones**
- [ ] **Where:** an iPhone with Safari and an Android phone.
- **Do:** in English and in Arabic: sign in, book, "Near me", leave the app for 10 minutes and come back. Set up the admin code on a phone too.
- **You must see:** everything readable, the page is up to date within a few seconds after coming back, and you're still signed in.
- **If not:** send me a screenshot and the name of the phone.

---

## Part 7. Emails ✉️

First choose the provider and tell me its **name** (section I, step 25d of the plan). I then write one small module for it.

**26. Sign-up and password emails**
- [ ] **Where:** **Authentication > Emails > SMTP Settings**, then **Templates**, then **Rate Limits**.
- **Do:** enter the provider's details yourself. Turn off click and open tracking at the provider. Paste the two files from `supabase/templates/`, with the subject from their first line. Then with your own emails, in Gmail, Outlook and Apple Mail:
  1. Sign up and confirm on your phone. Open the same link again.
  2. Use "Forgot password?" on one of two devices. Do it for the **admin** too: it asks for the new password and the 6 digits.
  3. Use a link that is older than 1 hour.
- **You must see:** our own email, in the inbox and not in spam. Used and old links say "This link doesn't work". The second device is signed out within an hour. Without the 6 digits the admin's password does not change.
- **If not:** if a link was used up before you pressed it, a mail scanner did it: tell me which mail program.

**27. Booking emails**
- [ ] **Where:** **Edge Functions > Secrets**, a terminal in the project folder, then **SQL Editor**.
- **Do:** follow steps 25e, 25f and 26 in section I of the plan. Then book, accept, suggest a time and cancel, with two accounts of yours.
- **You must see:** each email within about 2 minutes, in the language of the app. The admin page shows how many wait.
- **If not:** look at the log of the function in **Edge Functions > send-messages > Logs***. It has no names or addresses, so you can send it to me. To stop everything: `select private.set_sender(null);`

**28. A wrong sender loses nothing**
- [ ] **Where:** **Edge Functions > Secrets**.
- **Do:** change `MAIL_FROM` to an address on a domain that isn't yours. Make a booking for a day next week and accept it. Wait 5 minutes and look at "Emails" on the admin page. Then put the right address back.
- **You must see:** the number that waits goes up, and "not sent" doesn't. Within about 20 minutes of the correction the email arrives.
- **If not:** if "not sent" went up, send me the log of the function. It means that this provider says it in other words.

---

## Part 8. The real security check and Google 🌐

**29. Real CAPTCHA keys**
- [ ] **Where:** [dash.cloudflare.com](https://dash.cloudflare.com), **Turnstile**, then your host, then Supabase.
- **Do:** make a widget (type "Managed") with your domain as the hostname. Put the **Site Key** at your host as `VITE_TURNSTILE_SITE_KEY` and publish the app. **Only when you see the check on the sign-in page of the website and of `/app.html`:** turn the CAPTCHA on in Supabase and paste the **Secret Key** there yourself.
- **You must see:** you can sign up, sign in and reset a password on a computer and on both phones, in both languages.
- **If not:** the number in the red text says why. `110200`: the domain is missing in the widget. `110100` or `400020`: the site key is wrong. Anything that starts with `300` or `600`: try again, then another browser. To get everybody back in at once, turn it off in Supabase.
- ⚠️ Read "CAPTCHA in the phone apps" (section L of the plan) before the iPhone and Android apps are published. With the switch on, they need the check too.

**30. Google sign-in**
- [ ] **Where:** Google Cloud and Supabase: steps 17 to 24 in section I of the plan.
- **You must see:** what step 24 says. The most important: after you come with Google, a password that a stranger set for that email **doesn't** work.
- **If not:** remove `VITE_GOOGLE_SIGNIN` at your host, publish again, and tell me.

**31. Repeat the safety check**
- [ ] **Where:** **SQL Editor**, and **Authentication**.
- **Do:** run `supabase/checks/after_migrations.sql` once more. Look again at step 9.
- **You must see:** 14 times OK, "Confirm email" on, "Require current password" on, CAPTCHA on.
- **If not:** go back to the step of that setting.

---

## Part 9. Your support number ☎️

**32. Enter it and call it**
- [ ] **Where:** the bottom of the admin page.
- **Do:** enter the WhatsApp number, the number for calls, or both. Suspend a test center and open its page on a phone. Press the buttons.
- **You must see:** the phone calls, and WhatsApp opens with the right number.
- **If not:** send me the number of digits you typed and the message, not the number.

---

## When you're done

Send me: the steps that were different, with the exact text or a screenshot without keys, and the results of steps 6, 7, 8, 14, 15, 16, 21 and 28. Those are the ones that this laptop could not prove.

| What the laptop could not prove | Steps |
|---|---|
| Real sign-up, passwords, emails and links | 13, 18, 20, 26 |
| Supabase's own gateway and settings | 9, 10, 12, 19 |
| The real default rights on tables and functions | 6, 31 |
| That our code may delete a sign-in | 21 |
| The scheduled jobs (`pg_cron`) | 5, 7 |
| The function that sends emails, and `pg_net` | 27, 28 |
| Rate limits | 22 |
| CAPTCHA | 23, 29 |
| Two-step sign-in with the real service | 13 to 17, 26 |
| Heavy use | Not provable here. Step 22 is only a first look |
| Another version of Postgres | 8 |
| Real phones, and the real Google | 25, 30, 32 |

Before launch, make a **second** project, `sala7ny-live`, on the paid plan, and do the same steps there. Never copy the test project.
