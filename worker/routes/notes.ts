import { MAX_NOTE_LENGTH, type NoteKind } from '../../shared/api'
import { withAuth } from '../lib/auth'
import { json, readJsonObject } from '../lib/http'
import { oneOf, optionalPositiveInt, requiredId, requiredString } from '../lib/validate'
import { addNote, deleteNote, updateNote } from '../services/notes'

const MAX_PAGE = 100_000

/** { kind: "note" | "quote", body, page? } */
export const handleAddNote = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(
    await addNote(env, user, requiredId(params.editionId, 'editionId'), {
      kind: oneOf<NoteKind>(body.kind ?? 'note', 'kind', ['note', 'quote']),
      body: requiredString(body.body, 'The note', MAX_NOTE_LENGTH),
      page: optionalPositiveInt(body.page, 'Page', MAX_PAGE) ?? null,
    }),
    { status: 201 },
  )
})

/** { body, page? }: only your own notes. */
export const handleUpdateNote = withAuth(async ({ request, env, params, user }) => {
  const body = await readJsonObject(request)
  return json(
    await updateNote(env, user, requiredId(params.noteId, 'noteId'), {
      body: requiredString(body.body, 'The note', MAX_NOTE_LENGTH),
      page: optionalPositiveInt(body.page, 'Page', MAX_PAGE) ?? null,
    }),
  )
})

export const handleDeleteNote = withAuth(async ({ env, params, user }) => json(await deleteNote(env, user, requiredId(params.noteId, 'noteId'))))
