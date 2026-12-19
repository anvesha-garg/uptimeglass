import { ApiError } from "../api/client";
import { errorMessage } from "./errors";

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 300;

/** A friendly message for each way an AI request can fail. */
export function aiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "rate_limited") {
      return "You have used all your AI requests for this hour. Please try again later.";
    }
    if (error.code === "ai_unavailable") return "AI features are not available right now.";
    if (error.code === "ai_error") {
      return "The AI service could not answer right now. Please try again in a moment.";
    }
  }
  return errorMessage(error);
}

export function isQuestionValid(question: string): boolean {
  const length = question.trim().length;
  return length >= QUESTION_MIN && length <= QUESTION_MAX;
}
