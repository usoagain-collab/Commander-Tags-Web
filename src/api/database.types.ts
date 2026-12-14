// Generated from the live database. Do not edit by hand: rerun the type generator (src/api/README.md).
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      card_faces: {
        Row: {
          color_indicator: string[] | null
          colors: string[]
          defense: string | null
          face_index: number
          loyalty: string | null
          mana_cost: string | null
          name: string
          oracle_id: string
          oracle_text: string
          power: string | null
          toughness: string | null
          type_line: string
        }
        ComputedFields: never
        Insert: {
          color_indicator?: string[] | null
          colors?: string[]
          defense?: string | null
          face_index: number
          loyalty?: string | null
          mana_cost?: string | null
          name: string
          oracle_id: string
          oracle_text?: string
          power?: string | null
          toughness?: string | null
          type_line: string
        }
        Update: {
          color_indicator?: string[] | null
          colors?: string[]
          defense?: string | null
          face_index?: number
          loyalty?: string | null
          mana_cost?: string | null
          name?: string
          oracle_id?: string
          oracle_text?: string
          power?: string | null
          toughness?: string | null
          type_line?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_faces_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_faces_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
        ]
      }
      card_package_cards: {
        Row: {
          oracle_id: string
          package_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          oracle_id: string
          package_id: string
          quantity?: number
        }
        Update: {
          oracle_id?: string
          package_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "card_package_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_package_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_package_cards_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "card_packages"
            referencedColumns: ["id"]
          },
        ]
      }
      card_packages: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_packages_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      card_pool: {
        Row: {
          color_identity: string[]
          edhrec_rank: number | null
          is_land: boolean
          name: string
          oracle_id: string
          oracle_norm: string
          slugs: string[]
          summary: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          color_identity?: string[]
          edhrec_rank?: number | null
          is_land?: boolean
          name: string
          oracle_id: string
          oracle_norm?: string
          slugs?: string[]
          summary: NonNullable<Json>
        }
        Update: {
          color_identity?: string[]
          edhrec_rank?: number | null
          is_land?: boolean
          name?: string
          oracle_id?: string
          oracle_norm?: string
          slugs?: string[]
          summary?: NonNullable<Json>
        }
        Relationships: []
      }
      card_script_status: {
        Row: {
          attempts: number
          engine_version: string | null
          language_version: string | null
          missing_blocks: string[]
          oracle_hash: string | null
          oracle_id: string
          script_hash: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          engine_version?: string | null
          language_version?: string | null
          missing_blocks?: string[]
          oracle_hash?: string | null
          oracle_id: string
          script_hash?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          engine_version?: string | null
          language_version?: string | null
          missing_blocks?: string[]
          oracle_hash?: string | null
          oracle_id?: string
          script_hash?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_script_status_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: true
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_script_status_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: true
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
        ]
      }
      card_tags: {
        Row: {
          annotation: string | null
          oracle_id: string
          tag_id: string
          weight: string | null
        }
        ComputedFields: never
        Insert: {
          annotation?: string | null
          oracle_id: string
          tag_id: string
          weight?: string | null
        }
        Update: {
          annotation?: string | null
          oracle_id?: string
          tag_id?: string
          weight?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "card_tags_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_tags_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      card_tokens: {
        Row: {
          name: string
          oracle_id: string
          token_id: string
          type_line: string
        }
        ComputedFields: never
        Insert: {
          name: string
          oracle_id: string
          token_id: string
          type_line?: string
        }
        Update: {
          name?: string
          oracle_id?: string
          token_id?: string
          type_line?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_tokens_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "card_tokens_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
        ]
      }
      cards: {
        Row: {
          artist: string | null
          color_identity: string[]
          commander_legal: boolean | null
          default_illustration_id: string | null
          edhrec_rank: number | null
          game_changer: boolean
          games: string[]
          image_uris: Json | null
          layout: string | null
          legalities: NonNullable<Json>
          mana_cost: string | null
          mana_value: number
          name: string
          oracle_id: string
          oracle_text: string | null
          price_trend: Json | null
          price_usd: number | null
          produced_mana: string[]
          released_at: string | null
          store_prices: Json | null
          type_line: string
          updated_at: string
          commander_status: string | null
        }
        ComputedFields: "commander_status"
        Insert: {
          artist?: string | null
          color_identity?: string[]
          commander_legal?: never
          default_illustration_id?: string | null
          edhrec_rank?: number | null
          game_changer?: boolean
          games?: string[]
          image_uris?: Json | null
          layout?: string | null
          legalities?: NonNullable<Json>
          mana_cost?: string | null
          mana_value?: number
          name: string
          oracle_id: string
          oracle_text?: string | null
          price_trend?: Json | null
          price_usd?: number | null
          produced_mana?: string[]
          released_at?: string | null
          store_prices?: Json | null
          type_line?: string
          updated_at?: string
        }
        Update: {
          artist?: string | null
          color_identity?: string[]
          commander_legal?: never
          default_illustration_id?: string | null
          edhrec_rank?: number | null
          game_changer?: boolean
          games?: string[]
          image_uris?: Json | null
          layout?: string | null
          legalities?: NonNullable<Json>
          mana_cost?: string | null
          mana_value?: number
          name?: string
          oracle_id?: string
          oracle_text?: string | null
          price_trend?: Json | null
          price_usd?: number | null
          produced_mana?: string[]
          released_at?: string | null
          store_prices?: Json | null
          type_line?: string
          updated_at?: string
        }
        Relationships: []
      }
      checkin_answers: {
        Row: {
          better: number
          created_at: string
          easy: number
          liked: number
          month: string
          note: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          better: number
          created_at?: string
          easy: number
          liked: number
          month: string
          note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          better?: number
          created_at?: string
          easy?: number
          liked?: number
          month?: string
          note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkin_answers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      checkin_sends: {
        Row: {
          month: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          month: string
          sent_at?: string
          user_id: string
        }
        Update: {
          month?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkin_sends_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      collection: {
        Row: {
          foil_quantity: number
          oracle_id: string
          owner_id: string
          quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          foil_quantity?: number
          oracle_id: string
          owner_id?: string
          quantity?: number
          updated_at?: string
        }
        Update: {
          foil_quantity?: number
          oracle_id?: string
          owner_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "collection_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "collection_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_cards: {
        Row: {
          added_at: string
          finish: string
          for_trade: number
          id: string
          location_id: string | null
          oracle_id: string
          owner_id: string
          printing_id: string | null
          printing_info: Json | null
          quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          finish?: string
          for_trade?: number
          id?: string
          location_id?: string | null
          oracle_id: string
          owner_id?: string
          printing_id?: string | null
          printing_info?: Json | null
          quantity?: number
          updated_at?: string
        }
        Update: {
          added_at?: string
          finish?: string
          for_trade?: number
          id?: string
          location_id?: string | null
          oracle_id?: string
          owner_id?: string
          printing_id?: string | null
          printing_info?: Json | null
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_cards_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "collection_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "collection_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "collection_cards_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_locations: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          owner_id: string
          rule: Json | null
          sort: number
          style: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind?: string
          name: string
          owner_id?: string
          rule?: Json | null
          sort?: number
          style?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          owner_id?: string
          rule?: Json | null
          sort?: number
          style?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_locations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      combo_trios: {
        Row: {
          bracket_tag: string | null
          cards: string[]
          id: string
          popularity: number | null
          requires: number
          results: string[]
        }
        ComputedFields: never
        Insert: {
          bracket_tag?: string | null
          cards: string[]
          id: string
          popularity?: number | null
          requires?: number
          results?: string[]
        }
        Update: {
          bracket_tag?: string | null
          cards?: string[]
          id?: string
          popularity?: number | null
          requires?: number
          results?: string[]
        }
        Relationships: []
      }
      combos: {
        Row: {
          bracket_tag: string | null
          card_a: string
          card_b: string
          id: string
          popularity: number | null
          requires: number
          results: string[]
        }
        ComputedFields: never
        Insert: {
          bracket_tag?: string | null
          card_a: string
          card_b: string
          id: string
          popularity?: number | null
          requires?: number
          results?: string[]
        }
        Update: {
          bracket_tag?: string | null
          card_a?: string
          card_b?: string
          id?: string
          popularity?: number | null
          requires?: number
          results?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "combos_card_a_fkey"
            columns: ["card_a"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "combos_card_a_fkey"
            columns: ["card_a"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "combos_card_b_fkey"
            columns: ["card_b"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "combos_card_b_fkey"
            columns: ["card_b"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
        ]
      }
      deck_card_notes: {
        Row: {
          deck_id: string
          note: string
          oracle_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          deck_id: string
          note: string
          oracle_id: string
          updated_at?: string
        }
        Update: {
          deck_id?: string
          note?: string
          oracle_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_card_notes_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_cards: {
        Row: {
          added_at: string
          board: string
          category: string | null
          deck_id: string
          foil: boolean
          oracle_id: string
          printing_id: string | null
          printing_info: Json | null
          printing_split: Json | null
          quantity: number
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          board?: string
          category?: string | null
          deck_id: string
          foil?: boolean
          oracle_id: string
          printing_id?: string | null
          printing_info?: Json | null
          printing_split?: Json | null
          quantity?: number
        }
        Update: {
          added_at?: string
          board?: string
          category?: string | null
          deck_id?: string
          foil?: boolean
          oracle_id?: string
          printing_id?: string | null
          printing_info?: Json | null
          printing_split?: Json | null
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "deck_cards_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deck_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "deck_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
        ]
      }
      deck_change_log: {
        Row: {
          board: string
          changed_at: string
          deck_id: string
          edit_id: number
          from_qty: number
          id: number
          label: string | null
          name: string
          note: string | null
          oracle_id: string
          to_qty: number
        }
        ComputedFields: never
        Insert: {
          board: string
          changed_at?: string
          deck_id: string
          edit_id: number
          from_qty: number
          id?: never
          label?: string | null
          name: string
          note?: string | null
          oracle_id: string
          to_qty: number
        }
        Update: {
          board?: string
          changed_at?: string
          deck_id?: string
          edit_id?: number
          from_qty?: number
          id?: never
          label?: string | null
          name?: string
          note?: string | null
          oracle_id?: string
          to_qty?: number
        }
        Relationships: [
          {
            foreignKeyName: "deck_change_log_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_cobuild_links: {
        Row: {
          code: string
          created_at: string
          deck_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string
          created_at?: string
          deck_id: string
        }
        Update: {
          code?: string
          created_at?: string
          deck_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_cobuild_links_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: true
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_cobuilders: {
        Row: {
          added_at: string
          deck_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          deck_id: string
          user_id: string
        }
        Update: {
          added_at?: string
          deck_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_cobuilders_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deck_cobuilders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          deck_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string
          body: string
          created_at?: string
          deck_id: string
          id?: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          deck_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deck_comments_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_folders: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_folders_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_games: {
        Row: {
          created_at: string
          deck_id: string
          flops: string[]
          id: string
          note: string | null
          opponents: string | null
          owner_id: string
          played_on: string
          pod_size: number | null
          result: string
          standouts: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deck_id: string
          flops?: string[]
          id?: string
          note?: string | null
          opponents?: string | null
          owner_id?: string
          played_on?: string
          pod_size?: number | null
          result: string
          standouts?: string[]
        }
        Update: {
          created_at?: string
          deck_id?: string
          flops?: string[]
          id?: string
          note?: string | null
          opponents?: string | null
          owner_id?: string
          played_on?: string
          pod_size?: number | null
          result?: string
          standouts?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "deck_games_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deck_games_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_likes: {
        Row: {
          created_at: string
          deck_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deck_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          deck_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_likes_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deck_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_price_history: {
        Row: {
          day: string
          deck_id: string
          totals: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          day: string
          deck_id: string
          totals: NonNullable<Json>
        }
        Update: {
          day?: string
          deck_id?: string
          totals?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "deck_price_history_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_suggestions: {
        Row: {
          adds: string[]
          author_id: string
          created_at: string
          cuts: string[]
          decided_at: string | null
          deck_id: string
          id: string
          note: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          adds?: string[]
          author_id?: string
          created_at?: string
          cuts?: string[]
          decided_at?: string | null
          deck_id: string
          id?: string
          note?: string | null
          status?: string
        }
        Update: {
          adds?: string[]
          author_id?: string
          created_at?: string
          cuts?: string[]
          decided_at?: string | null
          deck_id?: string
          id?: string
          note?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "deck_suggestions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deck_suggestions_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      deck_versions: {
        Row: {
          card_count: number
          cards: NonNullable<Json>
          created_at: string
          deck_id: string
          id: string
          kind: string
          name: string | null
        }
        ComputedFields: never
        Insert: {
          card_count: number
          cards: NonNullable<Json>
          created_at?: string
          deck_id: string
          id?: string
          kind: string
          name?: string | null
        }
        Update: {
          card_count?: number
          cards?: NonNullable<Json>
          created_at?: string
          deck_id?: string
          id?: string
          kind?: string
          name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deck_versions_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
        ]
      }
      decks: {
        Row: {
          comments_open: boolean
          cover_oracle_id: string | null
          created_at: string
          custom_roles: NonNullable<Json>
          cutter: NonNullable<Json>
          description: string | null
          dismissed_suggestions: string[]
          folder_id: string | null
          help_note: string | null
          id: string
          mana_values: NonNullable<Json>
          name: string
          needs_help: boolean
          owner_id: string
          plays: Json | null
          playtest_flags: NonNullable<Json>
          precon: Json | null
          role_targets: NonNullable<Json>
          suggest_settings: NonNullable<Json>
          suggestion_style: string
          target_bracket: number
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          comments_open?: boolean
          cover_oracle_id?: string | null
          created_at?: string
          custom_roles?: NonNullable<Json>
          cutter?: NonNullable<Json>
          description?: string | null
          dismissed_suggestions?: string[]
          folder_id?: string | null
          help_note?: string | null
          id?: string
          mana_values?: NonNullable<Json>
          name?: string
          needs_help?: boolean
          owner_id?: string
          plays?: Json | null
          playtest_flags?: NonNullable<Json>
          precon?: Json | null
          role_targets?: NonNullable<Json>
          suggest_settings?: NonNullable<Json>
          suggestion_style?: string
          target_bracket?: number
          updated_at?: string
          visibility?: string
        }
        Update: {
          comments_open?: boolean
          cover_oracle_id?: string | null
          created_at?: string
          custom_roles?: NonNullable<Json>
          cutter?: NonNullable<Json>
          description?: string | null
          dismissed_suggestions?: string[]
          folder_id?: string | null
          help_note?: string | null
          id?: string
          mana_values?: NonNullable<Json>
          name?: string
          needs_help?: boolean
          owner_id?: string
          plays?: Json | null
          playtest_flags?: NonNullable<Json>
          precon?: Json | null
          role_targets?: NonNullable<Json>
          suggest_settings?: NonNullable<Json>
          suggestion_style?: string
          target_bracket?: number
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "decks_cover_oracle_id_fkey"
            columns: ["cover_oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "decks_cover_oracle_id_fkey"
            columns: ["cover_oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "decks_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "deck_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decks_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          created_at: string
          email: string | null
          id: number
          ip_hash: string | null
          message: string
          page: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          id?: never
          ip_hash?: string | null
          message: string
          page?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: never
          ip_hash?: string | null
          message?: string
          page?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      illustration_tags: {
        Row: {
          annotation: string | null
          illustration_id: string
          tag_id: string
          weight: string | null
        }
        ComputedFields: never
        Insert: {
          annotation?: string | null
          illustration_id: string
          tag_id: string
          weight?: string | null
        }
        Update: {
          annotation?: string | null
          illustration_id?: string
          tag_id?: string
          weight?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "illustration_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      import_runs: {
        Row: {
          counts: Json | null
          error: string | null
          finished_at: string | null
          id: number
          source: string
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          counts?: Json | null
          error?: string | null
          finished_at?: string | null
          id?: never
          source?: string
          started_at?: string
          status?: string
        }
        Update: {
          counts?: Json | null
          error?: string | null
          finished_at?: string | null
          id?: never
          source?: string
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      localized_printings: {
        Row: {
          checked_at: string
          image_v: string | null
          lang: string
          localized_id: string | null
          printing_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          image_v?: string | null
          lang: string
          localized_id?: string | null
          printing_id: string
        }
        Update: {
          checked_at?: string
          image_v?: string | null
          lang?: string
          localized_id?: string | null
          printing_id?: string
        }
        Relationships: []
      }
      playgroup_game_players: {
        Row: {
          deck_id: string | null
          deck_name: string | null
          game_id: string
          guest_name: string | null
          seat: number
          user_id: string | null
          won: boolean
        }
        ComputedFields: never
        Insert: {
          deck_id?: string | null
          deck_name?: string | null
          game_id: string
          guest_name?: string | null
          seat: number
          user_id?: string | null
          won?: boolean
        }
        Update: {
          deck_id?: string | null
          deck_name?: string | null
          game_id?: string
          guest_name?: string | null
          seat?: number
          user_id?: string | null
          won?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "playgroup_game_players_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playgroup_game_players_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "playgroup_games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playgroup_game_players_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      playgroup_games: {
        Row: {
          created_at: string
          created_by: string | null
          group_id: string
          id: string
          note: string | null
          played_on: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          group_id: string
          id?: string
          note?: string | null
          played_on?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          group_id?: string
          id?: string
          note?: string | null
          played_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "playgroup_games_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playgroup_games_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "playgroups"
            referencedColumns: ["id"]
          },
        ]
      }
      playgroup_members: {
        Row: {
          group_id: string
          joined_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          joined_at?: string
          user_id: string
        }
        Update: {
          group_id?: string
          joined_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "playgroup_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "playgroups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playgroup_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      playgroups: {
        Row: {
          created_at: string
          id: string
          invite_code: string
          name: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invite_code?: string
          name: string
          owner_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          invite_code?: string
          name?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "playgroups_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      preferred_printings: {
        Row: {
          oracle_id: string
          owner_id: string
          printing_id: string
          printing_info: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          oracle_id: string
          owner_id?: string
          printing_id: string
          printing_info?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          oracle_id?: string
          owner_id?: string
          printing_id?: string
          printing_info?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "preferred_printings_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "preferred_printings_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
        ]
      }
      prepared_json: {
        Row: {
          built_at: string
          data: NonNullable<Json>
          key: string
        }
        ComputedFields: never
        Insert: {
          built_at?: string
          data: NonNullable<Json>
          key: string
        }
        Update: {
          built_at?: string
          data?: NonNullable<Json>
          key?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          checkin_emails: boolean
          created_at: string
          custom_roles: NonNullable<Json>
          cutter_prefs: NonNullable<Json>
          default_role_targets: NonNullable<Json>
          display_name: string | null
          hidden_tags: string[]
          id: string
          tag_view: NonNullable<Json>
          theme: string
          trade_emails: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          checkin_emails?: boolean
          created_at?: string
          custom_roles?: NonNullable<Json>
          cutter_prefs?: NonNullable<Json>
          default_role_targets?: NonNullable<Json>
          display_name?: string | null
          hidden_tags?: string[]
          id: string
          tag_view?: NonNullable<Json>
          theme?: string
          trade_emails?: boolean
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          checkin_emails?: boolean
          created_at?: string
          custom_roles?: NonNullable<Json>
          cutter_prefs?: NonNullable<Json>
          default_role_targets?: NonNullable<Json>
          display_name?: string | null
          hidden_tags?: string[]
          id?: string
          tag_view?: NonNullable<Json>
          theme?: string
          trade_emails?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      schema_migrations: {
        Row: {
          applied_at: string
          name: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          name: string
        }
        Update: {
          applied_at?: string
          name?: string
        }
        Relationships: []
      }
      tag_links: {
        Row: {
          child_id: string
          parent_id: string
        }
        ComputedFields: never
        Insert: {
          child_id: string
          parent_id: string
        }
        Update: {
          child_id?: string
          parent_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tag_links_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tag_links_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          aliases: string[]
          description: string | null
          id: string
          kind: string
          label: string
          size: number
          slug: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          description?: string | null
          id: string
          kind: string
          label: string
          size?: number
          slug: string
        }
        Update: {
          aliases?: string[]
          description?: string | null
          id?: string
          kind?: string
          label?: string
          size?: number
          slug?: string
        }
        Relationships: []
      }
      trade_blocks: {
        Row: {
          blocked_id: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          blocked_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_blocks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_events: {
        Row: {
          author_id: string | null
          body: string | null
          created_at: string
          id: number
          kind: string
          trade_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body?: string | null
          created_at?: string
          id?: never
          kind: string
          trade_id: string
        }
        Update: {
          author_id?: string | null
          body?: string | null
          created_at?: string
          id?: never
          kind?: string
          trade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_events_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_events_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_items: {
        Row: {
          finish: string
          from_id: string
          id: string
          oracle_id: string
          printing_id: string | null
          printing_info: Json | null
          quantity: number
          trade_id: string
        }
        ComputedFields: never
        Insert: {
          finish?: string
          from_id: string
          id?: string
          oracle_id: string
          printing_id?: string | null
          printing_info?: Json | null
          quantity: number
          trade_id: string
        }
        Update: {
          finish?: string
          from_id?: string
          id?: string
          oracle_id?: string
          printing_id?: string | null
          printing_info?: Json | null
          quantity?: number
          trade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_items_from_id_fkey"
            columns: ["from_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_items_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "trade_items_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "trade_items_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_notifications: {
        Row: {
          created_at: string
          id: number
          kind: string
          read_at: string | null
          trade_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          kind: string
          read_at?: string | null
          trade_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: never
          kind?: string
          read_at?: string | null
          trade_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_notifications_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_profiles: {
        Row: {
          area: string | null
          created_at: string
          listed: boolean
          note: string | null
          show_wants: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          area?: string | null
          created_at?: string
          listed?: boolean
          note?: string | null
          show_wants?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          area?: string | null
          created_at?: string
          listed?: boolean
          note?: string | null
          show_wants?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_reports: {
        Row: {
          created_at: string
          id: number
          reason: string
          reported_id: string | null
          reporter_id: string | null
          trade_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          reason: string
          reported_id?: string | null
          reporter_id?: string | null
          trade_id?: string | null
        }
        Update: {
          created_at?: string
          id?: never
          reason?: string
          reported_id?: string | null
          reporter_id?: string | null
          trade_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trade_reports_reported_id_fkey"
            columns: ["reported_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_reports_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      trades: {
        Row: {
          closed_at: string | null
          created_at: string
          id: string
          proposer_id: string
          proposer_received: boolean
          recipient_id: string
          recipient_received: boolean
          status: string
          turn_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          id?: string
          proposer_id: string
          proposer_received?: boolean
          recipient_id: string
          recipient_received?: boolean
          status?: string
          turn_id?: string | null
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          id?: string
          proposer_id?: string
          proposer_received?: boolean
          recipient_id?: string
          recipient_received?: boolean
          status?: string
          turn_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trades_proposer_id_fkey"
            columns: ["proposer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trades_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trades_turn_id_fkey"
            columns: ["turn_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_tag_cards: {
        Row: {
          added_at: string
          oracle_id: string
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          oracle_id: string
          tag_id: string
        }
        Update: {
          added_at?: string
          oracle_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_tag_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "user_tag_cards_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "user_tag_cards_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "user_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      user_tags: {
        Row: {
          color: string
          created_at: string
          deck_id: string | null
          id: string
          name: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          deck_id?: string | null
          id?: string
          name: string
          owner_id?: string
        }
        Update: {
          color?: string
          created_at?: string
          deck_id?: string | null
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_tags_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "decks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_tags_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wishlist: {
        Row: {
          added_at: string
          foil: boolean
          note: string | null
          oracle_id: string
          owner_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          foil?: boolean
          note?: string | null
          oracle_id: string
          owner_id?: string
          quantity?: number
        }
        Update: {
          added_at?: string
          foil?: boolean
          note?: string | null
          oracle_id?: string
          owner_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "wishlist_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "card_summaries"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "wishlist_oracle_id_fkey"
            columns: ["oracle_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["oracle_id"]
          },
          {
            foreignKeyName: "wishlist_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      card_summaries: {
        Row: {
          artist: string | null
          can_be_commander: boolean | null
          color_identity: string[] | null
          commander_legal: boolean | null
          commander_status: string | null
          counts_as_land: boolean | null
          edhrec_rank: number | null
          game_changer: boolean | null
          image_art_crop: string | null
          image_normal: string | null
          instant_speed: boolean | null
          layout: string | null
          mana_cost: string | null
          mana_value: number | null
          max_copies: number | null
          name: string | null
          oracle_id: string | null
          price_trend: Json | null
          price_usd: number | null
          produced_mana: string[] | null
          store_prices: Json | null
          type_line: string | null
        }
        ComputedFields: never
        Insert: {
          artist?: string | null
          can_be_commander?: never
          color_identity?: string[] | null
          commander_legal?: boolean | null
          commander_status?: never
          counts_as_land?: never
          edhrec_rank?: number | null
          game_changer?: boolean | null
          image_art_crop?: never
          image_normal?: never
          instant_speed?: never
          layout?: string | null
          mana_cost?: string | null
          mana_value?: number | null
          max_copies?: never
          name?: string | null
          oracle_id?: string | null
          price_trend?: Json | null
          price_usd?: number | null
          produced_mana?: string[] | null
          store_prices?: Json | null
          type_line?: string | null
        }
        Update: {
          artist?: string | null
          can_be_commander?: never
          color_identity?: string[] | null
          commander_legal?: boolean | null
          commander_status?: never
          counts_as_land?: never
          edhrec_rank?: number | null
          game_changer?: boolean | null
          image_art_crop?: never
          image_normal?: never
          instant_speed?: never
          layout?: string | null
          mana_cost?: string | null
          mana_value?: number | null
          max_copies?: never
          name?: string | null
          oracle_id?: string | null
          price_trend?: Json | null
          price_usd?: number | null
          produced_mana?: string[] | null
          store_prices?: Json | null
          type_line?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      add_deck_comment: {
        Args: { p_body: string; p_deck: string }
        Returns: string
      }
      answer_trade: {
        Args: { p_action: string; p_id: string; p_message?: string }
        Returns: string
      }
      apply_deck_changes: {
        Args: {
          p_categories?: Json
          p_changes: Json
          p_deck: string
          p_notes?: Json
          p_printings?: Json
          p_snapshot_name?: string
          p_tag_cards?: Json
        }
        Returns: undefined
      }
      art_tag_ancestry: { Args: { slugs: string[] }; Returns: Json }
      art_tags_for_illustrations: { Args: { p_ids: string[] }; Returns: Json }
      avatar_url_ok: { Args: { u: string }; Returns: boolean }
      block_trader: {
        Args: { p_on: boolean; p_user: string }
        Returns: boolean
      }
      can_edit_deck: { Args: { p_deck: string }; Returns: boolean }
      card_tags_for: { Args: { oracle_ids: string[] }; Returns: Json }
      cards_with_wording: {
        Args: { lim?: number; p_identity?: string[]; p_phrases: string[] }
        Returns: {
          matched: string[]
          oracle_id: string
        }[]
      }
      clear_flag: {
        Args: { p_deck: string; p_oracle: string }
        Returns: undefined
      }
      cobuild_invite: { Args: { p_code: string }; Returns: Json }
      combo_trios_touching: { Args: { p_ids: string[] }; Returns: Json }
      combos_within: { Args: { p_ids: string[] }; Returns: Json }
      commander_status: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["cards"]["Row"],
            Database["public"]["Tables"]["cards"]["ComputedFields"]
          >
        }
        Returns: string
      }
      complete_trade: { Args: { p_id: string }; Returns: undefined }
      counter_trade: {
        Args: { p_id: string; p_items: Json; p_message: string }
        Returns: boolean
      }
      create_playgroup: { Args: { p_name: string }; Returns: string }
      decide_deck_suggestion: {
        Args: { p_id: string; p_status: string }
        Returns: boolean
      }
      deck_builder: { Args: { p_id: string }; Returns: Json }
      deck_bundle: {
        Args: { p_id: string; p_tags?: boolean; p_tokens?: boolean }
        Returns: Json
      }
      deck_cobuild: { Args: { p_deck: string }; Returns: Json }
      deck_preferred_printings: { Args: { p_deck: string }; Returns: Json }
      deck_social: { Args: { p_id: string }; Returns: Json }
      deck_suggestions_for: { Args: { p_deck: string }; Returns: Json }
      deck_viewable: { Args: { p_id: string }; Returns: boolean }
      delete_collection_location: { Args: { p_id: string }; Returns: number }
      delete_deck_comment: { Args: { p_id: string }; Returns: boolean }
      delete_playgroup_game: { Args: { p_id: string }; Returns: boolean }
      flag_card: { Args: { p_deck: string; p_oracle: string }; Returns: number }
      fuzzy_card_names: {
        Args: {
          lim?: number
          p_any_legality?: boolean
          p_commanders_only?: boolean
          p_identity?: string[]
          q: string
        }
        Returns: {
          artist: string | null
          can_be_commander: boolean | null
          color_identity: string[] | null
          commander_legal: boolean | null
          commander_status: string | null
          counts_as_land: boolean | null
          edhrec_rank: number | null
          game_changer: boolean | null
          image_art_crop: string | null
          image_normal: string | null
          instant_speed: boolean | null
          layout: string | null
          mana_cost: string | null
          mana_value: number | null
          max_copies: number | null
          name: string | null
          oracle_id: string | null
          price_trend: Json | null
          price_usd: number | null
          produced_mana: string[] | null
          store_prices: Json | null
          type_line: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "card_summaries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      is_deck_cobuilder: { Args: { p_deck: string }; Returns: boolean }
      is_playgroup_member: { Args: { p_group: string }; Returns: boolean }
      join_cobuild: { Args: { p_code: string }; Returns: string }
      join_playgroup: { Args: { p_code: string }; Returns: string }
      leave_cobuild: { Args: { p_deck: string }; Returns: boolean }
      leave_playgroup: { Args: { p_id: string }; Returns: boolean }
      log_playgroup_game: {
        Args: {
          p_group: string
          p_note: string
          p_played_on: string
          p_players: Json
        }
        Returns: string
      }
      manage_cobuild: {
        Args: { p_action: string; p_deck: string; p_user?: string }
        Returns: string
      }
      manage_playgroup: {
        Args: { p_action: string; p_id: string; p_value?: string }
        Returns: string
      }
      my_cobuild_decks: { Args: Record<PropertyKey, never>; Returns: Json }
      my_playgroups: { Args: Record<PropertyKey, never>; Returns: Json }
      my_tags_for: { Args: { p_deck: string }; Returns: Json }
      my_trade_blocks: { Args: Record<PropertyKey, never>; Returns: Json }
      my_trade_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      my_trades: { Args: Record<PropertyKey, never>; Returns: Json }
      normalize_card_name: { Args: { t: string }; Returns: string }
      oracle_norm: {
        Args: { p_name: string; p_text: string; p_type: string }
        Returns: string
      }
      oracle_tag_tree: { Args: Record<PropertyKey, never>; Returns: Json }
      oracle_tag_tree_live: { Args: Record<PropertyKey, never>; Returns: Json }
      playgroup_invite: { Args: { p_code: string }; Returns: Json }
      playgroup_view: { Args: { p_id: string }; Returns: Json }
      precon_list: { Args: Record<PropertyKey, never>; Returns: Json }
      precon_list_live: { Args: Record<PropertyKey, never>; Returns: Json }
      propose_trade: {
        Args: { p_items: Json; p_message: string; p_to: string }
        Returns: string
      }
      refresh_card_pool: { Args: Record<PropertyKey, never>; Returns: number }
      refresh_prepared: { Args: Record<PropertyKey, never>; Returns: Json }
      report_trader: {
        Args: { p_reason: string; p_trade: string; p_user: string }
        Returns: boolean
      }
      resolve_card_names: { Args: { names: string[] }; Returns: Json }
      search_cards: {
        Args: {
          lim?: number
          p_any_legality?: boolean
          p_commanders_only?: boolean
          p_identity?: string[]
          p_offset?: number
          q: string
        }
        Returns: {
          artist: string | null
          can_be_commander: boolean | null
          color_identity: string[] | null
          commander_legal: boolean | null
          commander_status: string | null
          counts_as_land: boolean | null
          edhrec_rank: number | null
          game_changer: boolean | null
          image_art_crop: string | null
          image_normal: string | null
          instant_speed: boolean | null
          layout: string | null
          mana_cost: string | null
          mana_value: number | null
          max_copies: number | null
          name: string | null
          oracle_id: string | null
          price_trend: Json | null
          price_usd: number | null
          produced_mana: string[] | null
          store_prices: Json | null
          type_line: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "card_summaries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      set_deck_like: {
        Args: { p_deck: string; p_on: boolean }
        Returns: number
      }
      set_trade_profile: {
        Args: {
          p_area: string
          p_listed: boolean
          p_note: string
          p_on: boolean
          p_show_wants: boolean
        }
        Returns: boolean
      }
      shared_deck: { Args: { p_id: string }; Returns: Json }
      snapshot_deck: {
        Args: { p_deck: string; p_kind?: string; p_name?: string }
        Returns: string
      }
      suggest_deck_changes: {
        Args: {
          p_adds: string[]
          p_cuts: string[]
          p_deck: string
          p_note: string
        }
        Returns: string
      }
      suggestion_pool: {
        Args: {
          p_exclude?: string[]
          p_identity: string[]
          p_lands?: boolean
          p_only?: string[]
          p_slugs: string[]
          p_tail?: number
          p_top?: number
        }
        Returns: Json
      }
      tokens_for: { Args: { p_ids: string[] }; Returns: Json }
      trade_blocked: { Args: { p_a: string; p_b: string }; Returns: boolean }
      trade_copies: {
        Args: {
          p_finish: string
          p_for_trade: boolean
          p_oracle: string
          p_printing: string
          p_user: string
        }
        Returns: number
      }
      trade_note: {
        Args: {
          p_author: string
          p_body: string
          p_kind: string
          p_trade: string
        }
        Returns: undefined
      }
      trade_set_items: {
        Args: { p_items: Json; p_me: string; p_them: string; p_trade: string }
        Returns: undefined
      }
      trade_unread: { Args: Record<PropertyKey, never>; Returns: number }
      trade_view: { Args: { p_id: string }; Returns: Json }
      trader_view: { Args: { p_user: string }; Returns: Json }
      traders_list: { Args: Record<PropertyKey, never>; Returns: Json }
      withdraw_deck_suggestion: { Args: { p_id: string }; Returns: boolean }
      wording_pool: {
        Args: {
          p_exclude?: string[]
          p_identity: string[]
          p_lim?: number
          p_only?: string[]
          p_phrases: string[]
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
