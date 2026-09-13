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

    // Build concise, token-optimized evaluation prompt
    let prompt = `You are a friendly, encouraging mentor reviewing student code solutions for a coding practice round in a bootcamp.
Difficulty Level: ${args.difficulty.toUpperCase()}
Note: This practice round carries NO numerical marks or grades. Provide constructive, clear, actionable feedback to help the student learn.

Format your response in neat, well-structured GitHub-flavored Markdown with:
1. An overall summary header with 2-3 encouraging sentences.
2. For each question below, a section with:
   - Question Title
   - Analysis: whether the approach is correct, optimal, or has bugs
   - Edge cases to consider (e.g. empty input, large numbers, boundary conditions)
   - Code cleanliness & best practices
   - Concrete tip / idiomatic improvement (with a brief snippet if helpful)
3. A key takeaway or pro tip for their coding journey.

Here are the questions and student's submitted code:
`;

    data.forEach((item, index) => {
      prompt += `\n--- Question ${index + 1}: ${item.question.title} ---\n`;
      prompt += `Description: ${item.question.description}\n`;
      if (item.question.sampleInput) prompt += `Sample Input: ${item.question.sampleInput}\n`;
      if (item.question.sampleOutput) prompt += `Sample Output: ${item.question.sampleOutput}\n`;
      if (item.submission && item.submission.code.trim()) {
        prompt += `Submitted Code (Language: ${item.submission.language}):\n\`\`\`${item.submission.language.toLowerCase()}\n${item.submission.code}\n\`\`\`\n`;
      } else {
        prompt += `Submitted Code: [No submission provided by student for this question]\n`;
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
              maxOutputTokens: 2048,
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
