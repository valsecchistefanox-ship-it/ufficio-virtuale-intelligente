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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      appointments: {
        Row: {
          appointment_date: string | null
          appointment_time: string
          category: string
          client_name: string
          created_at: string
          id: string
          location: string
          notes: string
          status: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          appointment_date?: string | null
          appointment_time?: string
          category?: string
          client_name?: string
          created_at?: string
          id?: string
          location?: string
          notes?: string
          status?: string
          title: string
          user_id: string
        }
        Update: {
          appointment_date?: string | null
          appointment_time?: string
          category?: string
          client_name?: string
          created_at?: string
          id?: string
          location?: string
          notes?: string
          status?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      assistant_skills: {
        Row: {
          assistant_id: string
          content: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assistant_id: string
          content: string
          user_id: string
        }
        Update: {
          assistant_id?: string
          content?: string
          user_id?: string
        }
        Relationships: []
      }
      clients: {
        Row: {
          address: string
          created_at: string
          email: string
          id: string
          name: string
          notes: string
          phone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          created_at?: string
          email?: string
          id?: string
          name: string
          notes?: string
          phone?: string
          user_id: string
        }
        Update: {
          address?: string
          created_at?: string
          email?: string
          id?: string
          name?: string
          notes?: string
          phone?: string
          user_id?: string
        }
        Relationships: []
      }
      email_drafts: {
        Row: {
          body: string
          created_at: string
          id: string
          recipient: string
          subject: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          id?: string
          recipient?: string
          subject: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          recipient?: string
          subject?: string
          user_id?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount: number
          client_name: string
          created_at: string
          due_date: string | null
          id: string
          notes: string
          status: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          client_name?: string
          created_at?: string
          due_date?: string | null
          id?: string
          notes?: string
          status?: string
          title: string
          user_id: string
        }
        Update: {
          amount?: number
          client_name?: string
          created_at?: string
          due_date?: string | null
          id?: string
          notes?: string
          status?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      jobs: {
        Row: {
          amount: number
          attachments: NonNullable<Json>
          category: string
          client_name: string
          created_at: string
          due_date: string | null
          id: string
          notes: string
          status: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          attachments?: NonNullable<Json>
          category?: string
          client_name?: string
          created_at?: string
          due_date?: string | null
          id?: string
          notes?: string
          status?: string
          title: string
          user_id: string
        }
        Update: {
          amount?: number
          attachments?: NonNullable<Json>
          category?: string
          client_name?: string
          created_at?: string
          due_date?: string | null
          id?: string
          notes?: string
          status?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      office_messages: {
        Row: {
          assistant_id: string
          content: string
          created_at: string
          id: string
          proposal: Json | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assistant_id: string
          content: string
          created_at?: string
          id?: string
          proposal?: Json | null
          role: string
          user_id: string
        }
        Update: {
          assistant_id?: string
          content?: string
          created_at?: string
          id?: string
          proposal?: Json | null
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      office_settings: {
        Row: {
          email: string
          name: string
          owner_name: string
          phone: string
          sector: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          email?: string
          name?: string
          owner_name?: string
          phone?: string
          sector?: string
          user_id: string
        }
        Update: {
          email?: string
          name?: string
          owner_name?: string
          phone?: string
          sector?: string
          user_id?: string
        }
        Relationships: []
      }
      price_items: {
        Row: {
          category: string
          created_at: string
          id: string
          notes: string
          price: number
          supplier: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          notes?: string
          price?: number
          supplier?: string
          title: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          notes?: string
          price?: number
          supplier?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      office_summary: { Args: Record<PropertyKey, never>; Returns: Json }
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
