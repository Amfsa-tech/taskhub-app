# Cancellation frontend update

- Task Details and mobile Track Task require an explicit reason before PATCH /api/tasks/:id/status. The six predefined choices send canonical codes; Others sends trimmed typed text, limited to 500 characters. Keep Task sends nothing.
- The API bindings reject empty or oversized reasons. Permanent deletion uses a separate DELETE binding. Logistics continues using its dedicated cancellation endpoint.
- Success refreshes task lists/details and wallet data. Only a positive refundedAmount produces a wallet refund message; zero or missing amounts do not imply a refund.
- Cancel is available only for open, assigned and in-progress work. Delete is hidden for awaiting-confirmation. Conflicts refresh server state and display its error message without a false success or automatic mutation retry.
- Tasker history and cancelled-task screens translate reason codes, show custom text when present, and use Cancelled by the customer when the reason is null. Cancelled or closed tasker tracking screens offer no start-work action.
- Mobile task reports use POST /api/tasks/report with targetType, targetId, reason and description. General support requests retain their existing endpoint. Web reporting already used the correct API.
- Unsupported Boost is hidden. iOS waits for the Actions sheet to dismiss before opening the cancellation reason dialog.

Validation: automated native screen interactions, API contract checks and isolated local browser tests cover reason selection, Keep Task, custom text, actual/zero refunds, submitted work and conflict refresh. No live tasks were cancelled. Backend code was not changed. Changes are local; no OTA, deployment or store release was performed.
