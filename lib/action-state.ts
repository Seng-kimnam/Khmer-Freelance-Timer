export type ActionState = { ok: boolean; message: string; inviteToken?: string }

export const initialActionState: ActionState = { ok: false, message: '' }
