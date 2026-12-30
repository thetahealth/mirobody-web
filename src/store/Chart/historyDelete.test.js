import { beforeEach, expect, it, vi } from "vitest";
vi.mock("../../api", () => ({ default: { chatHistory: vi.fn(), historyByPerson: vi.fn(), chatHistoryBySessionId: vi.fn() } }));
vi.mock("../account", () => ({ useAccountStore: { getState: () => ({ user_id: "u1", user_name: "Fixture", setCurrentQueryUserByUserId: vi.fn() }) } }));
vi.mock("../model", () => ({ useModelStore: { getState: () => ({ vs_list: [] }) } }));
vi.mock("./input", () => ({ useChartInputStore: { getState: () => ({}) } }));
vi.mock("consola", () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
import api from "../../api";
import { useChatStore } from "./index";
import { useChartDataStore } from "./data";
import { useChatHistoryStore } from "./history";

const row = (id) => ({ session_id: id, summary: id });
const store = () => useChatHistoryStore.getState();
const listed = (rows) => rows.map((item) => item.session_id);
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The two lists as a refresh leaves them, with `current` on screen. */
const open = async (ids, current) => {
  useChatStore.setState({ current_session_id: current });
  useChartDataStore.setState({ chartData: {} });
  serve(ids);
  store().refreshHistory();
  await settled();
};
const serve = (ids) => {
  api.chatHistory.mockResolvedValue({ summaries: ids.map(row) });
  api.historyByPerson.mockResolvedValue([{ person_name: "Fixture", sessions: ids.map(row) }]);
};

beforeEach(() => {
  vi.clearAllMocks();
  useChatHistoryStore.setState({
    conversation_list: [], conversation_list_raw: [], person_list: [], _historyController: null, _historyByPersonController: null,
  });
});

it("a deleted conversation stays gone while the next one is still loading", async () => {
  await open(["a", "b", "c"], "a");
  let loaded;
  api.chatHistoryBySessionId.mockReturnValue(new Promise((resolve) => (loaded = resolve)));

  serve(["b", "c"]);
  store().removeSessionsFromLists(["a"]);
  store().refreshHistory();
  const switching = useChartDataStore.getState().switchSession(row("b"));
  expect(listed(store().conversation_list)).toEqual(["b", "c"]);
  await settled();
  expect(useChatStore.getState().current_session_id).toBe("a");
  expect(listed(store().conversation_list)).toEqual(["b", "c"]);
  expect(listed(store().person_list[0].sessions)).toEqual(["b", "c"]);

  loaded({ history: [] });
  await switching;
  expect(useChatStore.getState().current_session_id).toBe("b");
});

it("deleting a comparison removes every pane of it", async () => {
  await open(["cmp_g1_0", "cmp_g1_1", "b"], "cmp_g1");
  expect(listed(store().conversation_list)).toEqual(["cmp_g1", "b"]);
  store().removeSessionsFromLists(["cmp_g1", "cmp_g1_0", "cmp_g1_1"]);
  expect(listed(store().conversation_list)).toEqual(["b"]);
  expect(listed(store().conversation_list_raw)).toEqual(["b"]);
  expect(listed(store().person_list[0].sessions_raw)).toEqual(["b"]);
});

it("a refresh still keeps the conversation on screen that the server does not list yet", async () => {
  await open(["b"], "b");
  store().addNewSessionToLists("new", null, "Fixture");
  useChatStore.setState({ current_session_id: "new" });
  store().refreshHistory();
  await settled();
  expect(listed(store().conversation_list)).toEqual(["new", "b"]);
});
