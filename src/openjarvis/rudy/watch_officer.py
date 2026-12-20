from addyosmani__agent_skills import AgentSkill

class WatchOfficer(AgentSkill):
    def __init__(self):
        super().__init__()
        self.task_starts = {}

    def on_task_start(self, task_id, task_type):
        self.task_starts[task_id] = time.time()

    def on_task_end(self, task_id, task_type, duration):
        start_time = self.task_starts.get(task_id)
        if start_time is not None:
            elapsed_time = time.time() - start_time
            if elapsed_time > 900:  # 15 minutes in seconds
                self.notify_alert(task_id, task_type, elapsed_time)

    def notify_alert(self, task_id, task_type, elapsed_time):
        # Implement logic to alert on task delay
        print(f"Alert: Task {task_id} of type {task_type} took {elapsed_time} seconds to complete, exceeding the 15-minute threshold.")
        # Additional alert logic can be added here, such as sending notifications or logging the event.