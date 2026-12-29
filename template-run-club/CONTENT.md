# Riverside Run Club: the example group all three community templates share

Community Organizer already has this group. Its details are the reference; use the same ones in Community Website and Community Newsletter.

- Name: Riverside Run Club. Label in the setup: "A run club".
- Line: Saturdays, 8:00. Place: North gate, Riverside Park.
- About: Saturday runs by the river. All paces welcome.
- 14 members. Organizers: Dana and Luis.

## Runs (days are counted from today, as the organizer's example does)

| Run | Day | Time | Place | Note |
| --- | --- | --- | --- | --- |
| Riverside loop | the next Saturday | 8:00 | North gate | 5 miles at an easy pace |
| Track night | the Tuesday after it | 18:30 | School track | Short intervals. Bring water. |
| Hill repeats | the Saturday after that | 8:00 | Mill Lane | Six hills, then coffee. |

## Community Website

- Headline: Saturday runs by the river
- Line under it: We meet at 8:00 at the north gate. Every pace is welcome.
- About: We are a free run club for anyone near the river. We meet every Saturday at 8:00 at the north gate.
- Blog: "A new route along the river" (The new loop is 5 miles, and most of it is flat. Picture: run-route), "How track night works" (We run short intervals in three groups, by pace. Picture: run-track), "What to bring on Saturday" (Water, a light layer, and shoes you have run in before. Picture: run-photo).
- Photos: "Saturday run by the river" (run-photo), "Track night" (run-track), "The new route" (run-route). Intro: From Saturday runs and track nights.

## Community Newsletter

- Subject: "January runs", with the month taken from the email's date.
- Heading: Riverside loop this Saturday (true in any month)
- Opening note: Hi everyone, we meet this Saturday at 8:00 at the north gate. It's 5 miles, and new runners are welcome.
- Picture at the top: run-route.
- What's on: the three runs above, each with its day, time and place.
- Can you help? We need two people to hand out water at Hill repeats. Reply to this email if you can.

## Files

- `run_art.py <folder>` writes the drawings as SVG, each in the colors of Porch, Noticeboard and Field day.
- `email.html` is the email design (open it after running `python3 run_art.py run-art`).
- `drafts/` has the three card pictures evan reviewed. The newsletter one still has the older heading, "First run of the year". They will be taken again from the changed templates.
