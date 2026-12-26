import { z } from "zod";

const label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value));
const version = z.number().int().min(0).max(2147483646);
export const collectionIdSchema = z
  .string()
  .regex(/^(?:person|project|topic|date):[a-z0-9-]{1,110}$/);
export const organizationPatchSchema = z
  .strictObject({
    noteVersion: version,
    operationVersion: version,
    title: label(120).nullable().optional(),
    tags: z.array(label(48)).max(5).nullable().optional(),
    excludedCollections: z.array(collectionIdSchema).max(128).optional(),
    /** Keep this note in one of the owner's existing collections. */
    addCollection: collectionIdSchema.optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.tags !== undefined ||
      value.excludedCollections !== undefined ||
      value.addCollection !== undefined,
  );
export type OrganizationPatch = z.infer<typeof organizationPatchSchema>;

/** A name of null returns a collection to its automatic name. */
export const collectionRenameSchema = z.strictObject({
  name: label(64).nullable(),
});

export interface NoteCollection {
  id: string;
  kind: "person" | "project" | "topic" | "date";
  label: string;
  /** Present when the label is the owner's name for the collection. */
  renamed?: boolean;
}
export type CollectionList = {
  collections: Array<
    NoteCollection & { noteCount: number; context?: string | null }
  >;
  nextCursor: string | null;
};
export interface NoteOrganization {
  noteVersion: number;
  operationVersion: number;
  title: string | null;
  tags: string[];
  collections: NoteCollection[];
  overrides: {
    title: string | null;
    tags: string[] | null;
    excludedCollections: string[];
  };
  status:
    | "disabled"
    | "waiting"
    | "processing"
    | "retrying"
    | "failed"
    | "ready"
    | "unavailable";
}
