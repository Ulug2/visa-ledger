// The reads Sponsor Ledger shares with every other agent site, through its action bridge.
// When another site's assistant calls this site's network, the bridge loads this module in
// a hidden frame on this site's origin. The reads use the same data and code as the page,
// and return only public government records, so every site may call them ("*").
// Nothing here can see the page or one visitor's comparison list.
import { Ledger } from "../js/ledger.js";
import { ActionSchemas } from "../js/action-schemas.js";

class BridgeActions {
  /** Every site on the web: these reads return only public register data. */
  static EVERY_SITE = ["*"];

  static ledger = new Ledger();

  static registerActions(actions) {
    const shared = { availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE };
    actions.register({ ...ActionSchemas.lookupEmployer(), ...shared, execute: (args) => BridgeActions.ledger.lookup(args) });
    actions.register({ ...ActionSchemas.checkPosting(), ...shared, execute: (args) => BridgeActions.ledger.checkPosting(args) });
    actions.register({ ...ActionSchemas.compareEmployers(), ...shared, execute: (args) => BridgeActions.ledger.compare(args) });
    actions.register({ ...ActionSchemas.getSources(), ...shared, execute: () => BridgeActions.ledger.sources() });
  }
}

export const registerActions = BridgeActions.registerActions;
