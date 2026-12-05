import { relations, sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

export const LANG_CODES = ['zh-CN', 'zh-HK', 'nl-NL', 'en-US'] as const
export const CLIP_TYPES = ['word', 'sentence', 'combined'] as const
export const AUDIENCES = ['adult', 'kids'] as const
export const VISUAL_MODES = ['standard', 'kids'] as const

export const speechUsage = sqliteTable(
  'speech_usage',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    monthKey: text('month_key').notNull(),
    dayKey: text('day_key').notNull(),
    clientKey: text('client_key').notNull(),
    secondsUsed: real('seconds_used').notNull(),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index('speech_usage_month_key_idx').on(table.monthKey),
    index('speech_usage_day_client_idx').on(table.dayKey, table.clientKey),
  ],
)

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email'),
    displayName: text('display_name'),
    provider: text('provider', { enum: ['apple', 'google'] }).notNull(),
    providerSub: text('provider_sub').notNull(),
    plan: text('plan', { enum: ['free', 'pro'] }).notNull().default('free'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex('users_provider_sub_unique').on(table.provider, table.providerSub),
    check('users_provider_check', sql`${table.provider} IN ('apple', 'google')`),
    check('users_plan_check', sql`${table.plan} IN ('free', 'pro')`),
  ],
)

export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
)

export const userCardProgress = sqliteTable(
  'user_card_progress',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    trackId: text('track_id').notNull(),
    cardId: text('card_id').notNull(),
    bestScore: real('best_score').default(0),
    attempts: integer('attempts').default(0),
    updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.trackId, table.cardId] }),
    index('user_card_progress_track_id_idx').on(table.trackId),
  ],
)

export const conversations = sqliteTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    locale: text('locale', { enum: ['zh-CN', 'zh-HK', 'nl-NL'] }).notNull(),
    scenarioId: text('scenario_id').notNull(),
    title: text('title').notNull(),
    updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index('conversations_user_id_idx').on(table.userId)],
)

export const conversationTurns = sqliteTable(
  'conversation_turns',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    conversationId: text('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['teacher', 'user'] }).notNull(),
    spokenText: text('spoken_text').notNull(),
    phonetic: text('phonetic'),
    translation: text('translation'),
    coachingTip: text('coaching_tip'),
    nativeSuggestion: text('native_suggestion'),
    pronunciationScore: real('pronunciation_score'),
    pronunciationDetails: text('pronunciation_details'),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index('conversation_turns_conversation_id_idx').on(table.conversationId),
    check('conversation_turns_role_check', sql`${table.role} IN ('teacher', 'user')`),
  ],
)

export const aiTeacherUsage = sqliteTable(
  'ai_teacher_usage',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    dayKey: text('day_key').notNull(),
    clientKey: text('client_key').notNull(),
    kind: text('kind', { enum: ['turn', 'tts'] }).notNull(),
    neuronUnits: integer('neuron_units').notNull().default(0),
    azureCheck: integer('azure_check', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index('ai_teacher_usage_day_client_idx').on(table.dayKey, table.clientKey, table.kind),
    index('ai_teacher_usage_day_idx').on(table.dayKey),
  ],
)

export const teacherSavedPhrases = sqliteTable(
  'teacher_saved_phrases',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    turnId: integer('turn_id').notNull().references(() => conversationTurns.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.turnId] }),
    index('teacher_saved_phrases_turn_id_idx').on(table.turnId),
  ],
)

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(strftime('%s', 'now') * 1000)`)

export const concepts = sqliteTable('concepts', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  category: text('category').notNull(),
  iconR2Key: text('icon_r2_key'),
  createdAt: createdAt(),
})

export const lexemes = sqliteTable(
  'lexemes',
  {
    id: text('id').primaryKey(),
    conceptId: text('concept_id')
      .notNull()
      .references(() => concepts.id, { onDelete: 'cascade' }),
    langCode: text('lang_code', { enum: LANG_CODES }).notNull(),
    scriptText: text('script_text').notNull(),
    romanization: text('romanization'),
    tonePattern: text('tone_pattern'),
    exampleSentence: text('example_sentence'),
    exampleRomanization: text('example_romanization'),
    createdAt: createdAt(),
  },
  (table) => [
    index('lexemes_concept_id_idx').on(table.conceptId),
    index('lexemes_lang_code_idx').on(table.langCode),
  ],
)

export const audioAssets = sqliteTable(
  'audio_assets',
  {
    id: text('id').primaryKey(),
    lexemeId: text('lexeme_id')
      .notNull()
      .references(() => lexemes.id, { onDelete: 'cascade' }),
    clipType: text('clip_type', { enum: CLIP_TYPES }).notNull(),
    r2Key: text('r2_key').notNull(),
    versionHash: text('version_hash').notNull(),
    ttsProvider: text('tts_provider').notNull(),
    pitchContourJson: text('pitch_contour_json'),
    createdAt: createdAt(),
  },
  (table) => [index('audio_assets_lexeme_id_idx').on(table.lexemeId)],
)

export const tracks = sqliteTable(
  'tracks',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    targetLangCode: text('target_lang_code', { enum: LANG_CODES }).notNull(),
    translationLangCode: text('translation_lang_code', {
      enum: LANG_CODES,
    }).notNull(),
    audience: text('audience', { enum: AUDIENCES }).notNull(),
    isFreeTier: integer('is_free_tier', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: createdAt(),
  },
  (table) => [index('tracks_is_free_tier_idx').on(table.isFreeTier)],
)

export const trackItems = sqliteTable(
  'track_items',
  {
    id: text('id').primaryKey(),
    trackId: text('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    conceptId: text('concept_id')
      .notNull()
      .references(() => concepts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [
    index('track_items_track_id_idx').on(table.trackId),
    index('track_items_concept_id_idx').on(table.conceptId),
    uniqueIndex('track_items_track_position_unique').on(
      table.trackId,
      table.position,
    ),
  ],
)

export const userProfiles = sqliteTable('user_profiles', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  displayName: text('display_name').notNull(),
  visualMode: text('visual_mode', { enum: VISUAL_MODES })
    .notNull()
    .default('standard'),
  createdAt: createdAt(),
})

export const userProgress = sqliteTable(
  'user_progress',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => userProfiles.id, { onDelete: 'cascade' }),
    lexemeId: text('lexeme_id')
      .notNull()
      .references(() => lexemes.id, { onDelete: 'cascade' }),
    intervalDays: real('interval_days').notNull().default(0),
    easeFactor: real('ease_factor').notNull().default(2.5),
    repetitions: integer('repetitions').notNull().default(0),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }),
    lastReviewedAt: integer('last_reviewed_at', { mode: 'timestamp_ms' }),
    lastPronunciationScore: real('last_pronunciation_score'),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(strftime('%s', 'now') * 1000)`),
  },
  (table) => [
    index('user_progress_profile_id_idx').on(table.profileId),
    index('user_progress_lexeme_id_idx').on(table.lexemeId),
    uniqueIndex('user_progress_profile_lexeme_unique').on(
      table.profileId,
      table.lexemeId,
    ),
  ],
)

export const pronunciationAttempts = sqliteTable(
  'pronunciation_attempts',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => userProfiles.id, { onDelete: 'cascade' }),
    lexemeId: text('lexeme_id')
      .notNull()
      .references(() => lexemes.id, { onDelete: 'cascade' }),
    score: real('score').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index('pronunciation_attempts_profile_id_idx').on(table.profileId),
    index('pronunciation_attempts_lexeme_id_idx').on(table.lexemeId),
  ],
)

export const conceptsRelations = relations(concepts, ({ many }) => ({
  lexemes: many(lexemes),
  trackItems: many(trackItems),
}))

export const lexemesRelations = relations(lexemes, ({ one, many }) => ({
  concept: one(concepts, {
    fields: [lexemes.conceptId],
    references: [concepts.id],
  }),
  audioAssets: many(audioAssets),
  userProgress: many(userProgress),
  pronunciationAttempts: many(pronunciationAttempts),
}))

export const audioAssetsRelations = relations(audioAssets, ({ one }) => ({
  lexeme: one(lexemes, {
    fields: [audioAssets.lexemeId],
    references: [lexemes.id],
  }),
}))

export const tracksRelations = relations(tracks, ({ many }) => ({
  items: many(trackItems),
}))

export const trackItemsRelations = relations(trackItems, ({ one }) => ({
  track: one(tracks, {
    fields: [trackItems.trackId],
    references: [tracks.id],
  }),
  concept: one(concepts, {
    fields: [trackItems.conceptId],
    references: [concepts.id],
  }),
}))

export const userProfilesRelations = relations(userProfiles, ({ many }) => ({
  progress: many(userProgress),
  pronunciationAttempts: many(pronunciationAttempts),
}))

export const userProgressRelations = relations(userProgress, ({ one }) => ({
  profile: one(userProfiles, {
    fields: [userProgress.profileId],
    references: [userProfiles.id],
  }),
  lexeme: one(lexemes, {
    fields: [userProgress.lexemeId],
    references: [lexemes.id],
  }),
}))

export const pronunciationAttemptsRelations = relations(
  pronunciationAttempts,
  ({ one }) => ({
    profile: one(userProfiles, {
      fields: [pronunciationAttempts.profileId],
      references: [userProfiles.id],
    }),
    lexeme: one(lexemes, {
      fields: [pronunciationAttempts.lexemeId],
      references: [lexemes.id],
    }),
  }),
)

export const schema = {
  speechUsage,
  users,
  sessions,
  userCardProgress,
  concepts,
  lexemes,
  audioAssets,
  tracks,
  trackItems,
  userProfiles,
  userProgress,
  pronunciationAttempts,
  conceptsRelations,
  lexemesRelations,
  audioAssetsRelations,
  tracksRelations,
  trackItemsRelations,
  userProfilesRelations,
  userProgressRelations,
  pronunciationAttemptsRelations,
}

export type Concept = typeof concepts.$inferSelect
export type NewConcept = typeof concepts.$inferInsert
export type Lexeme = typeof lexemes.$inferSelect
export type NewLexeme = typeof lexemes.$inferInsert
export type AudioAsset = typeof audioAssets.$inferSelect
export type NewAudioAsset = typeof audioAssets.$inferInsert
export type Track = typeof tracks.$inferSelect
export type NewTrack = typeof tracks.$inferInsert
export type TrackItem = typeof trackItems.$inferSelect
export type NewTrackItem = typeof trackItems.$inferInsert
export type UserProfile = typeof userProfiles.$inferSelect
export type NewUserProfile = typeof userProfiles.$inferInsert
export type UserProgress = typeof userProgress.$inferSelect
export type NewUserProgress = typeof userProgress.$inferInsert
export type PronunciationAttempt = typeof pronunciationAttempts.$inferSelect
export type NewPronunciationAttempt = typeof pronunciationAttempts.$inferInsert
