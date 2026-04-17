import { describe, it, expect } from "vitest";
import { TodoStore } from "../../src/agent/todo-store.js";
import { createTodoWriteTool } from "../../src/agent/tools/todo-write-tool.js";
import { createTodoReadTool } from "../../src/agent/tools/todo-read-tool.js";

describe("TodoStore", () => {
  it("creates items with auto-incrementing IDs", () => {
    const store = new TodoStore();
    const a = store.create("Task A");
    const b = store.create("Task B");
    expect(a.id).toBe("todo_1");
    expect(b.id).toBe("todo_2");
    expect(store.size).toBe(2);
  });

  it("creates with explicit status", () => {
    const store = new TodoStore();
    const item = store.create("Running task", "in_progress");
    expect(item.status).toBe("in_progress");
  });

  it("updates content, status, and activeForm", () => {
    const store = new TodoStore();
    const item = store.create("Original");
    const updated = store.update(item.id, {
      content: "Changed",
      status: "completed",
      activeForm: "Finishing up",
    });
    expect(updated!.content).toBe("Changed");
    expect(updated!.status).toBe("completed");
    expect(updated!.activeForm).toBe("Finishing up");
  });

  it("returns null for unknown id on update", () => {
    const store = new TodoStore();
    expect(store.update("nope", { content: "x" })).toBeNull();
  });

  it("removes items", () => {
    const store = new TodoStore();
    store.create("A");
    const b = store.create("B");
    expect(store.remove(b.id)).toBe(true);
    expect(store.size).toBe(1);
    expect(store.remove(b.id)).toBe(false);
  });

  it("clears all items and resets ID counter", () => {
    const store = new TodoStore();
    store.create("A");
    store.create("B");
    store.clear();
    expect(store.size).toBe(0);
    const next = store.create("C");
    expect(next.id).toBe("todo_1");
  });

  it("lists all items", () => {
    const store = new TodoStore();
    store.create("A");
    store.create("B");
    const list = store.list();
    expect(list).toHaveLength(2);
    expect(list[0].content).toBe("A");
  });

  it("summary formats correctly", () => {
    const store = new TodoStore();
    store.create("Pending task");
    const item = store.create("Active task");
    store.update(item.id, { status: "in_progress" });
    store.create("Done task");
    store.update("todo_3", { status: "completed" });

    const s = store.summary();
    expect(s).toContain("[ ] Pending task");
    expect(s).toContain("[~] Active task");
    expect(s).toContain("[x] Done task");
  });

  it("summary returns 'No tasks.' when empty", () => {
    const store = new TodoStore();
    expect(store.summary()).toBe("No tasks.");
  });
});

describe("todo_write tool", () => {
  it("creates a task", async () => {
    const store = new TodoStore();
    const tool = createTodoWriteTool(store);
    const result = await tool.execute({ action: "create", content: "Write tests" });
    const parsed = JSON.parse(result);
    expect(parsed.id).toBe("todo_1");
    expect(parsed.content).toBe("Write tests");
    expect(parsed.status).toBe("pending");
  });

  it("requires content for create", async () => {
    const store = new TodoStore();
    const tool = createTodoWriteTool(store);
    const result = await tool.execute({ action: "create" });
    const parsed = JSON.parse(result);
    expect(parsed.error).toBeDefined();
  });

  it("updates a task", async () => {
    const store = new TodoStore();
    store.create("Original");
    const tool = createTodoWriteTool(store);
    const result = await tool.execute({ action: "update", id: "todo_1", status: "in_progress", activeForm: "Working" });
    const parsed = JSON.parse(result);
    expect(parsed.status).toBe("in_progress");
    expect(parsed.content).toBe("Original");
  });

  it("deletes a task", async () => {
    const store = new TodoStore();
    store.create("To delete");
    const tool = createTodoWriteTool(store);
    const result = await tool.execute({ action: "delete", id: "todo_1" });
    const parsed = JSON.parse(result);
    expect(parsed.deleted).toBe(true);
    expect(store.size).toBe(0);
  });

  it("clears all tasks", async () => {
    const store = new TodoStore();
    store.create("A");
    store.create("B");
    const tool = createTodoWriteTool(store);
    const result = await tool.execute({ action: "clear" });
    const parsed = JSON.parse(result);
    expect(parsed.cleared).toBe(true);
    expect(store.size).toBe(0);
  });
});

describe("todo_read tool", () => {
  it("returns summary by default", async () => {
    const store = new TodoStore();
    store.create("My task");
    const tool = createTodoReadTool(store);
    const result = await tool.execute({});
    expect(result).toContain("[ ] My task");
  });

  it("returns JSON format", async () => {
    const store = new TodoStore();
    store.create("Task 1");
    const tool = createTodoReadTool(store);
    const result = await tool.execute({ format: "json" });
    const parsed = JSON.parse(result);
    expect(parsed.todos).toHaveLength(1);
    expect(parsed.total).toBe(1);
  });
});
