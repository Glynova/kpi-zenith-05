import { phPack } from "./packs/ph-pack";
import { PackRegistry } from "./registry";

export * from "./money";
export * from "./types";
export * from "./ruleset-repository";
export * from "./registry";
export * from "./engine-flag";
export * from "./profile-repository";
export * from "./orchestrator";
export * from "./payslip-snapshot";
export * from "./email-format";
export * from "./ui-helpers";
export * from "./payslip-templates";
export * from "./legal-entity-service";
export {
  PHPack,
  PhBirBracketSchema,
  PhStatutoryRulesetSchema,
  phPack,
  type PhStatutoryRuleset,
} from "./packs/ph-pack";
export * from "./packs/generic-pack";

export function createDefaultPackRegistry(): PackRegistry {
  return new PackRegistry([phPack]);
}
