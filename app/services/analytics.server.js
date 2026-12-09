import prisma from "../db.server";
import { gql } from "./gql.server";
import { PRESETS } from "../components/filters";

const DAY = 864e5;

// ?range=7|30|90 → { id, from, to } plus the previous period of the same length (for "vs previous").
export function rangeFrom(url) {
  const id = PRESETS.some((p) => p.id === url.searchParams.get("range")) ? url.searchParams.get("range") : "30";
  const to = new Date();
  const from = new Date(to - Number(id) * DAY);
  return { id, from, to, prevFrom: new Date(from - Number(id) * DAY), prevTo: from };
}

// Selected quiz from ?quiz, else the default quiz, else the first.
export async function pickQuiz(shop, url) {
  const quizzes = await prisma.quiz.findMany({ where: { shop }, orderBy: { createdAt: "asc" } });
  const quiz = quizzes.find((q) => q.id === url.searchParams.get("quiz")) || quizzes.find((q) => q.isDefault) || quizzes[0] || null;
  return { quiz, quizzes: quizzes.map((q) => ({ id: q.id, name: q.name })) };
}

export function loadRows(shop, quizId, from, to, { full = true } = {}) {
  const where = { shop, quizId, createdAt: { gte: from, lt: to } };
  return Promise.all([
    prisma.response.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: full
        ? { id: true, createdAt: true, completedAt: true, cartedAt: true, checkoutAt: true, email: true, path: true, answers: true, scores: true, tags: true, recommended: true }
        : { id: true, createdAt: true, completedAt: true, cartedAt: true, checkoutAt: true, email: true },
    }),
    prisma.quizOrder.findMany({ where, select: { id: true, responseId: true, createdAt: true, totalShop: true } }),
  ]);
}

export async function shopFacts(admin) {
  const d = await gql(admin, `{ shop { currencyCode ianaTimezone } }`);
  return d.shop;
}

export async function productTitles(admin, ids) {
  if (!ids.length) return {};
  const d = await gql(admin, `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Product { id title } } }`, { ids });
  return Object.fromEntries(d.nodes.filter(Boolean).map((n) => [n.id, n.title]));
}
