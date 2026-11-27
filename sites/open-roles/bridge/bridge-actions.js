// The reads Open Roles shares with every other agent site, through its action bridge. They
// return only public job postings, so every site may call them ("*"). Nothing here can see
// the page or one visitor's saved roles.
import { Board } from "../js/board.js";
import { ActionSchemas } from "../js/action-schemas.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static board = new Board();

  static registerActions(actions) {
    const shared = { availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE };
    actions.register({ ...ActionSchemas.searchRoles(), ...shared, execute: (args) => BridgeActions.board.search(args) });
    actions.register({ ...ActionSchemas.getRole(), ...shared, execute: (args) => BridgeActions.board.role(args) });
    actions.register({ ...ActionSchemas.listCompanies(), ...shared, execute: () => BridgeActions.board.companies() });
  }
}

export const registerActions = BridgeActions.registerActions;
