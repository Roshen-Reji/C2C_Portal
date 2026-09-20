import { action } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";

// Ensure process.env is typed in Convex V8 runtime
declare const process: { env: Record<string, string | undefined> };

export const evaluateRound = action({
  args: {
    dayId: v.id("days"),
    difficulty: v.union(v.literal("beginner"), v.literal("intermediate"), v.literal("advanced")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      throw new Error("Unauthorized");
    }

    const data: Array<{
      question: {
        title: string;
        description: string;
        sampleInput?: string;
        sampleOutput?: string;
      };
      submission: {
        code: string;
        language: string;
      } | null;
    }> = await ctx.runQuery(internal.coding.getQuestionsAndSubmissionsForEval, {
      userId,
      dayId: args.dayId,
      difficulty: args.difficulty,
    });

    if (!data || data.length === 0) {
      return { success: false, message: "No questions found for this round.", feedback: "No questions found for this round." };
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      const fallbackFeedback = `### ⚠️ AI Evaluation Notice\n\nThe Gemini API Key (\`GEMINI_API_KEY\`) is not yet configured in the environment settings.\n\nYour solutions have been successfully saved in the database! Once an admin sets up the API key, automatic feedback generation will be active.`;
      await ctx.runMutation(internal.coding.saveCodingFeedbackInternal, {
        userId,
        dayId: args.dayId,
        difficulty: args.difficulty,
        feedback: fallbackFeedback,
      });
      return { success: true, feedback: fallbackFeedback };
    }

    // Token budget: problem descriptions and pasted code dominate the input,
    // and the two of them are what actually blow up cost as a round grows. Cap
    // each so a long description or a pasted file can't run away, and keep the
    // instructions terse — the model does not need prose to produce this shape.
    const truncate = (text: string, limit: number) =>
      text.length > limit ? `${text.slice(0, limit)}\n…[truncated]` : text;

    const MAX_DESC = 600;
    const MAX_CODE = 2000;

    let prompt = `Mentor reviewing bootcamp coding solutions (${args.difficulty}). No marks are given; feedback only.
Reply in GitHub Markdown:
- One short encouraging intro (2 sentences max).
- Per question: "### <title>" then brief bullets for Correctness, Edge cases, Style, and one concrete improvement (snippet only if it earns its place).
- One closing takeaway.
Be specific and terse. Skip praise padding.
`;

    data.forEach((item, index) => {
      prompt += `\n## Q${index + 1}: ${item.question.title}\n${truncate(item.question.description, MAX_DESC)}\n`;
      if (item.question.sampleInput) prompt += `In: ${truncate(item.question.sampleInput, 200)}\n`;
      if (item.question.sampleOutput) prompt += `Out: ${truncate(item.question.sampleOutput, 200)}\n`;
      if (item.submission && item.submission.code.trim()) {
        const lang = item.submission.language.toLowerCase();
        prompt += `\`\`\`${lang}\n${truncate(item.submission.code, MAX_CODE)}\n\`\`\`\n`;
      } else {
        prompt += `[not attempted]\n`;
      }
    });

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              temperature: 0.4,
              // Feedback is bullets, not prose — this is ample and caps the
              // per-round output cost.
              maxOutputTokens: 1200,
            },
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Gemini API error:", errorText);
        const errorFeedback = `### ⚠️ Evaluation Service Note\n\nCould not reach the AI evaluation service (Status: ${response.status}). Please try requesting evaluation again in a few moments.`;
        await ctx.runMutation(internal.coding.saveCodingFeedbackInternal, {
          userId,
          dayId: args.dayId,
          difficulty: args.difficulty,
          feedback: errorFeedback,
        });
        return { success: false, feedback: errorFeedback };
      }

      const resJson = await response.json();
      const feedbackText =
        resJson.candidates?.[0]?.content?.parts?.[0]?.text ||
        "Evaluation completed, but no text was returned.";

      await ctx.runMutation(internal.coding.saveCodingFeedbackInternal, {
        userId,
        dayId: args.dayId,
        difficulty: args.difficulty,
        feedback: feedbackText,
      });

      return { success: true, feedback: feedbackText };
    } catch (err: any) {
      console.error("Evaluation exception:", err);
      const errorFeedback = `### ⚠️ Evaluation Error\n\nAn unexpected error occurred while communicating with the AI service: ${err?.message || "Unknown error"}. Your code submissions are saved safely.`;
      await ctx.runMutation(internal.coding.saveCodingFeedbackInternal, {
        userId,
        dayId: args.dayId,
        difficulty: args.difficulty,
        feedback: errorFeedback,
      });
      return { success: false, feedback: errorFeedback };
    }
  },
});
