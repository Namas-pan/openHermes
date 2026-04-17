/** Todo store — track task progress during an agent run.
 *
 * In-memory task list that the agent can create, update, and read.
 * Results are attached to AgentResult for display.
 */

export interface TodoItem {
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed";
  activeForm?: string;
}

export class TodoStore {
  private items: Map<string, TodoItem> = new Map();
  private nextId = 1;

  /** Create a new todo item. Returns the item. */
  create(content: string, status: TodoItem["status"] = "pending"): TodoItem {
    const id = `todo_${this.nextId++}`;
    const item: TodoItem = { id, content, status };
    this.items.set(id, item);
    return item;
  }

  /** Update an existing todo item. */
  update(id: string, changes: Partial<Pick<TodoItem, "content" | "status" | "activeForm">>): TodoItem | null {
    const item = this.items.get(id);
    if (!item) return null;
    if (changes.content !== undefined) item.content = changes.content;
    if (changes.status !== undefined) item.status = changes.status;
    if (changes.activeForm !== undefined) item.activeForm = changes.activeForm;
    return item;
  }

  /** Get a specific todo item. */
  get(id: string): TodoItem | undefined {
    return this.items.get(id);
  }

  /** Get all todo items. */
  list(): TodoItem[] {
    return Array.from(this.items.values());
  }

  /** Remove a todo item. */
  remove(id: string): boolean {
    return this.items.delete(id);
  }

  /** Clear all items. */
  clear(): void {
    this.items.clear();
    this.nextId = 1;
  }

  /** Number of items. */
  get size(): number {
    return this.items.size;
  }

  /** Summary for display. */
  summary(): string {
    const items = this.list();
    if (items.length === 0) return "No tasks.";
    return items.map((item) => {
      const icon = item.status === "completed" ? "[x]" : item.status === "in_progress" ? "[~]" : "[ ]";
      return `${icon} ${item.content}`;
    }).join("\n");
  }
}
