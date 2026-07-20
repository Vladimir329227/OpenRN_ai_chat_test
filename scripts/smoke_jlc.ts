import { routeMessage } from "../src/services/triage";
import { intakeHandoffOpener, handleIntakeTurn, isIntakeActive } from "../src/store/intake";
import { isUaeLegalTopic } from "../src/services/guardrails";

async function main() {
  const q1 = "What is a Mirror Will?";
  const q2 = "Please help me draft a Will for my family in Dubai, I need a lawyer";
  console.log("topic Mirror", await isUaeLegalTopic(q1));
  console.log("triage Mirror", await routeMessage(q1));
  console.log("topic complex", await isUaeLegalTopic(q2));
  console.log("triage complex", await routeMessage(q2));
  const h = intakeHandoffOpener(undefined, q2);
  console.log("handoff id", h.conversationId);
  console.log("handoff text", h.answer.slice(0, 200));
  console.log("active", isIntakeActive(h.conversationId));
  const t2 = handleIntakeTurn(
    h.conversationId,
    "John Smith, 01-01-1980, British, UAE domicile, Christian, +971500000000, email@test.com, Dubai Marina, Male, Married"
  );
  console.log("next prompt", t2.answer.slice(0, 160));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
