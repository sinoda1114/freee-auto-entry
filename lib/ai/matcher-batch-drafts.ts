import type { CreateMatcherCondition, EntrySide } from "@/lib/freee/wallet";
import type { MatcherBatchLlmRule } from "./matcher-batch-llm-suggestion";

export function batchLlmRulesToDrafts(
  rules: MatcherBatchLlmRule[],
): Array<{
  transactionId: number;
  entrySide: EntrySide;
  description: string;
  condition: CreateMatcherCondition;
  accountItemName: string;
  taxName: string;
}> {
  const drafts: Array<{
    transactionId: number;
    entrySide: EntrySide;
    description: string;
    condition: CreateMatcherCondition;
    accountItemName: string;
    taxName: string;
  }> = [];
  for (const rule of rules) {
    for (const transactionId of rule.transactionIds) {
      drafts.push({
        transactionId,
        entrySide: rule.entrySide,
        description: rule.description,
        condition: rule.condition,
        accountItemName: rule.accountItemName,
        taxName: rule.taxName,
      });
    }
  }
  return drafts;
}
