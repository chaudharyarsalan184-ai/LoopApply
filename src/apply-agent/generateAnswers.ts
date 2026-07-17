import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { logger } from "../logger.js";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

export async function generateAnswer(
  question: string,
  jobDescription: string,
  jobTitle: string,
  company: string,
): Promise<string> {
  const prompt = `You are helping a job applicant answer an application form question.

## Resume
${config.applicant.resumeText}

## Job
${jobTitle} at ${company}

## Job Description
${jobDescription.slice(0, 6000)}

## Question
${question}

Write a concise, professional answer (2-4 sentences). Be specific to this role and company. Do not use placeholders.`;

  const response = await anthropic.messages.create({
    model: config.anthropic.model,
    max_tokens: 512,
    messages: [{ role: "user", content: prompt }],
  });

  const text =
    response.content[0]?.type === "text" ? response.content[0].text.trim() : "";

  if (!text) {
    throw new Error("Empty answer from Claude");
  }

  logger.info({ question: question.slice(0, 80) }, "Generated application answer");
  return text;
}

export async function generateAnswersForQuestions(
  questions: string[],
  jobDescription: string,
  jobTitle: string,
  company: string,
): Promise<Record<string, string>> {
  const answers: Record<string, string> = {};

  for (const question of questions) {
    answers[question] = await generateAnswer(
      question,
      jobDescription,
      jobTitle,
      company,
    );
  }

  return answers;
}
