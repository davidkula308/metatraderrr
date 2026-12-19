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
      account_command_leases: {
        Row: {
          account_id: string
          held_until: string
          holders: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          held_until: string
          holders?: number
        }
        Update: {
          account_id?: string
          held_until?: string
          holders?: number
        }
        Relationships: []
      }
      account_connections: {
        Row: {
          account_id: string
          created_at: string
          license_version: number
          proof_app: string
          scope: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          license_version: number
          proof_app: string
          scope: string
          token_hash: string
        }
        Update: {
          account_id?: string
          created_at?: string
          license_version?: number
          proof_app?: string
          scope?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_connections_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      account_installation_connections: {
        Row: {
          account_id: string
          created_at: string
          device_id: string
          encrypted_token: string
          license_version: number
          proof_app: string
          scope: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          device_id: string
          encrypted_token: string
          license_version: number
          proof_app: string
          scope: string
          token_hash: string
        }
        Update: {
          account_id?: string
          created_at?: string
          device_id?: string
          encrypted_token?: string
          license_version?: number
          proof_app?: string
          scope?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_installation_connections_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      account_logs: {
        Row: {
          account_id: string
          created_at: string
          data: NonNullable<Json>
          id: number
          kind: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          data: NonNullable<Json>
          id?: number
          kind: string
        }
        Update: {
          account_id?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: number
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_logs_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "trading_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      account_pairing_connections: {
        Row: {
          account_id: string
          code_hash: string
          created_at: string
          encrypted_token: string
          license_version: number
          proof_app: string
          scope: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          code_hash: string
          created_at?: string
          encrypted_token: string
          license_version: number
          proof_app: string
          scope: string
          token_hash: string
        }
        Update: {
          account_id?: string
          code_hash?: string
          created_at?: string
          encrypted_token?: string
          license_version?: number
          proof_app?: string
          scope?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_pairing_connections_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_pairing_connections_code_hash_fkey"
            columns: ["code_hash"]
            isOneToOne: true
            referencedRelation: "account_pairings"
            referencedColumns: ["code_hash"]
          },
        ]
      }
      account_pairings: {
        Row: {
          account_id: string
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          license_version: number
          max_uses: number
          target: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          license_version: number
          max_uses?: number
          target: string
          use_count?: number
        }
        Update: {
          account_id?: string
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          license_version?: number
          max_uses?: number
          target?: string
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "account_pairings_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      app_licenses: {
        Row: {
          account_access_version: number
          activated_at: string | null
          apps: string[]
          created_at: string
          customer: string
          device_id: string | null
          device_key: Json | null
          duration_days: number | null
          expires_at: string | null
          id: string
          key_hash: string
          key_label: string
          last_seen_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          account_access_version?: number
          activated_at?: string | null
          apps?: string[]
          created_at?: string
          customer?: string
          device_id?: string | null
          device_key?: Json | null
          duration_days?: number | null
          expires_at?: string | null
          id?: string
          key_hash: string
          key_label: string
          last_seen_at?: string | null
          status?: string
        }
        Update: {
          account_access_version?: number
          activated_at?: string | null
          apps?: string[]
          created_at?: string
          customer?: string
          device_id?: string | null
          device_key?: Json | null
          duration_days?: number | null
          expires_at?: string | null
          id?: string
          key_hash?: string
          key_label?: string
          last_seen_at?: string | null
          status?: string
        }
        Relationships: []
      }
      crypto_transfers: {
        Row: {
          account_id: string
          asset: string
          channel: string
          created_at: string
          credit_usdt: number
          debit_usd: number
          delivered_at: string | null
          delivery_attempts: number
          delivery_status: string
          destination_address: string
          last_error: string | null
          network: string
          next_attempt_at: string
          source_account: string
          status: string
          tenant_id: string | null
          transfer_id: string
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string
          asset?: string
          channel?: string
          created_at?: string
          credit_usdt: number
          debit_usd: number
          delivered_at?: string | null
          delivery_attempts?: number
          delivery_status?: string
          destination_address: string
          last_error?: string | null
          network?: string
          next_attempt_at?: string
          source_account: string
          status?: string
          tenant_id?: string | null
          transfer_id: string
          wallet_id: string
        }
        Update: {
          account_id?: string
          asset?: string
          channel?: string
          created_at?: string
          credit_usdt?: number
          debit_usd?: number
          delivered_at?: string | null
          delivery_attempts?: number
          delivery_status?: string
          destination_address?: string
          last_error?: string | null
          network?: string
          next_attempt_at?: string
          source_account?: string
          status?: string
          tenant_id?: string | null
          transfer_id?: string
          wallet_id?: string
        }
        Relationships: []
      }
      customer_app_devices: {
        Row: {
          account_id: string
          activated_at: string
          app: string
          device_id: string
          device_key: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          account_id: string
          activated_at?: string
          app: string
          device_id: string
          device_key: NonNullable<Json>
        }
        Update: {
          account_id?: string
          activated_at?: string
          app?: string
          device_id?: string
          device_key?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "customer_app_devices_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_labels: {
        Row: {
          account_id: string
          customer_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          customer_id: string
        }
        Update: {
          account_id?: string
          customer_id?: string
        }
        Relationships: []
      }
      fbs_account_links: {
        Row: {
          account_id: string
          encrypted_token: string
          linked_at: string
          login: string
          server: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          encrypted_token: string
          linked_at?: string
          login: string
          server: string
        }
        Update: {
          account_id?: string
          encrypted_token?: string
          linked_at?: string
          login?: string
          server?: string
        }
        Relationships: []
      }
      license_device_options: {
        Row: {
          account_id: string
          device_limit: number
          encrypted_key: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          device_limit?: number
          encrypted_key?: string | null
        }
        Update: {
          account_id?: string
          device_limit?: number
          encrypted_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "license_device_options_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      license_extra_devices: {
        Row: {
          account_id: string
          created_at: string
          device_id: string
          device_key: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          device_id: string
          device_key: NonNullable<Json>
        }
        Update: {
          account_id?: string
          created_at?: string
          device_id?: string
          device_key?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "license_extra_devices_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      license_manager_config: {
        Row: {
          credential_hash: string
          id: number
        }
        ComputedFields: never
        Insert: {
          credential_hash: string
          id?: number
        }
        Update: {
          credential_hash?: string
          id?: number
        }
        Relationships: []
      }
      license_manager_sessions: {
        Row: {
          expires_at: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          token_hash: string
        }
        Update: {
          expires_at?: string
          token_hash?: string
        }
        Relationships: []
      }
      license_proof_nonces: {
        Row: {
          expires_at: string
          nonce: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          nonce: string
        }
        Update: {
          expires_at?: string
          nonce?: string
        }
        Relationships: []
      }
      license_rate_limits: {
        Row: {
          attempts: number
          bucket: string
          window_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          bucket: string
          window_at?: string
        }
        Update: {
          attempts?: number
          bucket?: string
          window_at?: string
        }
        Relationships: []
      }
      license_removed_devices: {
        Row: {
          account_id: string
          device_id: string
          removed_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          device_id: string
          removed_at?: string
        }
        Update: {
          account_id?: string
          device_id?: string
          removed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "license_removed_devices_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_bindings: {
        Row: {
          account_id: string
          central_license_id: string
          installation_id: string
          local_device_id: string | null
          review_source: string
          reviewed_at: string
          subject_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          central_license_id: string
          installation_id: string
          local_device_id?: string | null
          review_source: string
          reviewed_at?: string
          subject_id: string
          tenant_id: string
        }
        Update: {
          account_id?: string
          central_license_id?: string
          installation_id?: string
          local_device_id?: string | null
          review_source?: string
          reviewed_at?: string
          subject_id?: string
          tenant_id?: string
        }
        Relationships: []
      }
      terminal: {
        Row: {
          id: number
          state: NonNullable<Json>
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          id?: number
          state: NonNullable<Json>
          updated_at?: string
          version?: number
        }
        Update: {
          id?: number
          state?: NonNullable<Json>
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      terminal_log: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: number
          kind: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data: NonNullable<Json>
          id?: number
          kind: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: number
          kind?: string
        }
        Relationships: []
      }
      trading_accounts: {
        Row: {
          id: string
          license_id: string | null
          state: NonNullable<Json>
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          id: string
          license_id?: string | null
          state: NonNullable<Json>
          updated_at?: string
          version?: number
        }
        Update: {
          id?: string
          license_id?: string | null
          state?: NonNullable<Json>
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "trading_accounts_license_id_fkey"
            columns: ["license_id"]
            isOneToOne: true
            referencedRelation: "app_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      account_clear_history: {
        Args: { p_account: string; p_balance?: boolean; p_from: number }
        Returns: number
      }
      account_command_begin: {
        Args: { p_account: string; p_first?: boolean; p_hold_ms: number }
        Returns: Json
      }
      account_command_release: {
        Args: { p_account: string }
        Returns: undefined
      }
      account_crypto_debit: {
        Args: {
          p_account: string
          p_expected: number
          p_logs: Json
          p_state: Json
          p_transfer: Json
        }
        Returns: string
      }
      account_pairing_claim: {
        Args: { p_hash: string; p_target: string }
        Returns: Json
      }
      account_pairing_redeem: {
        Args: {
          p_encrypted_token: string
          p_hash: string
          p_target: string
          p_token_hash: string
        }
        Returns: Json
      }
      account_terminal_commit: {
        Args: {
          p_account: string
          p_expected: number
          p_logs: Json
          p_reset: boolean
          p_state: Json
        }
        Returns: number
      }
      account_terminal_save: {
        Args: {
          p_account: string
          p_command: boolean
          p_expected: number
          p_logs: Json
          p_reset: boolean
          p_state: Json
        }
        Returns: number
      }
      accounts_due_for_tick: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      add_license_device_slot: { Args: { p_account: string }; Returns: number }
      crypto_transfer_debit: {
        Args: {
          p_expected: number
          p_logs: Json
          p_state: Json
          p_transfer: Json
        }
        Returns: string
      }
      customer_license_bind: {
        Args: {
          p_app: string
          p_customer: string
          p_device: string
          p_hash: string
          p_key: Json
        }
        Returns: Json
      }
      license_bind: {
        Args: { p_app: string; p_device: string; p_hash: string; p_key: Json }
        Returns: Json
      }
      license_consume_nonce: { Args: { p_nonce: string }; Returns: boolean }
      license_rate_allow: {
        Args: { p_bucket: string; p_limit: number }
        Returns: boolean
      }
      manager_activate_current_device: {
        Args: { p_account: string; p_device: string; p_key: Json }
        Returns: Json
      }
      remove_current_simulator_license: {
        Args: { p_account: string; p_device: string }
        Returns: boolean
      }
      replace_legacy_license_key: {
        Args: {
          p_account: string
          p_encrypted: string
          p_hash: string
          p_label: string
        }
        Returns: string
      }
      reset_customer_devices: { Args: { p_account: string }; Returns: boolean }
      tenant_review_mapping: {
        Args: {
          p_account: string
          p_installation: string
          p_subject: string
          p_tenant: string
        }
        Returns: boolean
      }
      terminal_clear_balance_records: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      terminal_clear_history: { Args: { p_from: number }; Returns: number }
      terminal_commit: {
        Args: {
          p_expected: number
          p_logs: Json
          p_reset: boolean
          p_state: Json
        }
        Returns: number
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
