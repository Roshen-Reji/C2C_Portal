

# Project Objective


Your primary goal is to fix existing logic bugs while preserving all existing functionality.

DO NOT rewrite working modules.
DO NOT change database schema unless absolutely necessary.
DO NOT introduce breaking changes.
Every fix must remain backwards compatible.

---

# General Rules

- Preserve existing UI/UX unless required.
- Keep code modular.
- Do not duplicate logic.
- Validate both frontend and backend.
- Never trust frontend validation alone.
- Every permission check must happen on the backend.
- Write clean, documented code.

---

# BUG 1
## Assignment Submission After Deadline

### Current Problem

Sometimes students can still submit assignments after the submission deadline even when:

- Late Submission = OFF

The submission is accepted.

However,

- Score becomes 0.

This is incorrect behaviour.

### Expected Behaviour

If

Current Time > Submission Deadline

AND

Late Submission == FALSE

Then:

- Reject the submission completely.
- Return a proper error message.
- Do NOT save files.
- Do NOT create submission records.
- Do NOT assign zero marks.
- Student should clearly know that the submission window has closed.

### Acceptance Criteria

✅ Submission endpoint rejects late submissions.

✅ UI displays proper error.

✅ No database entry is created.

✅ No file upload occurs.

---

# BUG 2
## Password Rules During Registration

### Current Problem

Many registrations fail because users don't know the password requirements.

Currently:

User enters password

↓

Registration fails

↓

Generic error shown

No password rules are visible.

### Expected Behaviour

Before registration OR immediately after password validation fails:

Display password requirements clearly.

Example:

Password must contain:

- Minimum 8 characters
- One uppercase letter
- One lowercase letter
- One number
- One special character

Validation should happen in real time if possible.

Backend validation must still remain.

### Acceptance Criteria

✅ Password rules always visible.

OR

✅ Visible immediately after first validation failure.

Backend validation unchanged.

---

# BUG 3
## Deleted Quiz Results Cannot Be Reattempted

### Current Problem

Admin or Volunteer deletes:

- Quiz Result

or

- Student Quiz Record

But student still cannot attempt the quiz again.

System still thinks quiz is completed.

### Expected Behaviour

Deleting quiz attempt should completely reset quiz eligibility.

After deletion:

Student should see:

- Attempt Quiz

instead of

Completed

System must allow a fresh attempt.

### Acceptance Criteria

Deleting quiz result resets:

- completion state
- attempt state
- eligibility

Student can retake normally.

---

# BUG 4
## Department Change Logic

This is the highest priority bug.

### Current Behaviour

Student selects:

Computer Science

↓

Completes Day 1 Quiz

↓

Later changes department to Electronics

↓

Electronics Day 1 appears

Completed

even though the Electronics quiz was never attempted.

This is incorrect.

---

# Expected Behaviour

Question availability must depend on BOTH:

- Current Department
- Actual Attempt Record

NOT only Day Number.

Questions should be isolated per department.

Example

Student:

Department = CS

Attempts:

Day 3 CS Quiz

↓

Changes Department

to EC

↓

Student should now see

Day 3 EC Quiz

Available

NOT Completed.

---

# Important Scoring Rule

Changing departments must NEVER create duplicate points.

Example

Student completed

CS Day 3 Quiz

↓

Earned points

↓

Changes to EC

↓

Attempts EC Day 3 Quiz

↓

Student may attempt it

BUT

Total points for Day 3 should NOT increase.

Only one department's quiz per day contributes to leaderboard/score.

The student may learn from other departments but cannot farm points.

---

# Required Logic

Progress should be tracked using:

Student

+

Department

+

Day

+

Quiz

NOT only

Student

+

Day

Leaderboard should calculate:

Maximum one score per day.

Department switching must not duplicate rewards.

---

# Acceptance Criteria

Scenario 1

CS Student

↓

Completes Day 2

↓

Changes to EC

↓

EC Day 2 becomes available

PASS

---

Scenario 2

Attempts EC Day 2

↓

Gets practice experience

↓

Leaderboard score remains unchanged

PASS

---

Scenario 3

Switches back to CS

↓

Original CS progress still exists

PASS

---

Scenario 4

Department-specific assignments

and quizzes

are displayed correctly

PASS

---

# Testing Requirements

Create automated tests for:

## Assignment

- before deadline
- after deadline
- late submissions enabled
- late submissions disabled

## Registration

- weak password
- strong password
- password rules visible

## Quiz Reset

- delete result
- delete attempt
- reattempt allowed

## Department

CS → EC

EC → CS

Multiple switches

Leaderboard score

Progress persistence

Question visibility

---

# Deliverables

For every fix provide:

1. Root cause
2. Files modified
3. Logic explanation
4. Migration (if needed)
5. Edge cases considered
6. Tests added

Do not mark the task complete until every acceptance criterion passes.