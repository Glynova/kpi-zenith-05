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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      accounts_payable: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          due_date: string | null
          id: string
          notes: string | null
          paid: number
          purchase_order_id: string | null
          status: string
          supplier_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          created_at?: string
          due_date?: string | null
          id?: string
          notes?: string | null
          paid?: number
          purchase_order_id?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          due_date?: string | null
          id?: string
          notes?: string | null
          paid?: number
          purchase_order_id?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounts_payable_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accounts_payable_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accounts_payable_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      accounts_receivable: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          customer_id: string | null
          due_date: string | null
          id: string
          notes: string | null
          paid: number
          sale_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          created_at?: string
          customer_id?: string | null
          due_date?: string | null
          id?: string
          notes?: string | null
          paid?: number
          sale_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          customer_id?: string | null
          due_date?: string | null
          id?: string
          notes?: string | null
          paid?: number
          sale_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounts_receivable_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accounts_receivable_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accounts_receivable_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accounts_receivable_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      addon_groups: {
        Row: {
          archived: boolean
          business_id: string
          created_at: string
          id: string
          name: string
          rule: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          business_id: string
          created_at?: string
          id?: string
          name: string
          rule?: string
        }
        Update: {
          archived?: boolean
          business_id?: string
          created_at?: string
          id?: string
          name?: string
          rule?: string
        }
        Relationships: [
          {
            foreignKeyName: "addon_groups_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      addon_option_components: {
        Row: {
          business_id: string
          component_product_id: string
          entered_quantity: number | null
          entered_unit: string | null
          id: string
          option_id: string
          quantity: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          component_product_id: string
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          option_id: string
          quantity: number
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          component_product_id?: string
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          option_id?: string
          quantity?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "addon_option_components_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "addon_option_components_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "addon_option_components_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "addon_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "addon_option_components_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      addon_options: {
        Row: {
          archived: boolean
          business_id: string
          created_at: string
          extra_price: number
          group_id: string
          id: string
          kitchen_note: string | null
          name: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          business_id: string
          created_at?: string
          extra_price?: number
          group_id: string
          id?: string
          kitchen_note?: string | null
          name: string
          sort?: number
        }
        Update: {
          archived?: boolean
          business_id?: string
          created_at?: string
          extra_price?: number
          group_id?: string
          id?: string
          kitchen_note?: string | null
          name?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "addon_options_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "addon_options_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "addon_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_applications: {
        Row: {
          audience: string | null
          company: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          motivation: string | null
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          user_id: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          company?: string | null
          created_at?: string
          email: string
          full_name: string
          id?: string
          motivation?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id: string
          website?: string | null
        }
        Update: {
          audience?: string | null
          company?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          motivation?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          website?: string | null
        }
        Relationships: []
      }
      affiliate_clicks: {
        Row: {
          click_day: string
          created_at: string
          id: string
          landing_path: string | null
          partner_id: string | null
          referral_code: string
          referrer: string | null
          user_agent: string | null
          visitor_hash: string | null
        }
        ComputedFields: never
        Insert: {
          click_day?: string
          created_at?: string
          id?: string
          landing_path?: string | null
          partner_id?: string | null
          referral_code: string
          referrer?: string | null
          user_agent?: string | null
          visitor_hash?: string | null
        }
        Update: {
          click_day?: string
          created_at?: string
          id?: string
          landing_path?: string | null
          partner_id?: string | null
          referral_code?: string
          referrer?: string | null
          user_agent?: string | null
          visitor_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_clicks_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "affiliate_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_commissions: {
        Row: {
          business_id: string | null
          commission_amount: number
          commission_rate: number
          created_at: string
          currency: string
          cycle_key: string | null
          discount_amount: number
          entry_type: string
          external_reference: string | null
          gross_amount: number
          id: string
          invoice_id: string | null
          net_amount: number
          note: string | null
          partner_id: string
          payment_id: string | null
          payout_id: string | null
          period_index: number
          referral_id: string | null
          reverses_id: string | null
          source_type: string
          status: string
          subscription_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          commission_amount?: number
          commission_rate?: number
          created_at?: string
          currency?: string
          cycle_key?: string | null
          discount_amount?: number
          entry_type?: string
          external_reference?: string | null
          gross_amount?: number
          id?: string
          invoice_id?: string | null
          net_amount?: number
          note?: string | null
          partner_id: string
          payment_id?: string | null
          payout_id?: string | null
          period_index?: number
          referral_id?: string | null
          reverses_id?: string | null
          source_type?: string
          status?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string | null
          commission_amount?: number
          commission_rate?: number
          created_at?: string
          currency?: string
          cycle_key?: string | null
          discount_amount?: number
          entry_type?: string
          external_reference?: string | null
          gross_amount?: number
          id?: string
          invoice_id?: string | null
          net_amount?: number
          note?: string | null
          partner_id?: string
          payment_id?: string | null
          payout_id?: string | null
          period_index?: number
          referral_id?: string | null
          reverses_id?: string | null
          source_type?: string
          status?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_commissions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "billing_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "affiliate_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "subscription_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "affiliate_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "affiliate_referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_reverses_id_fkey"
            columns: ["reverses_id"]
            isOneToOne: false
            referencedRelation: "affiliate_commissions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_partners: {
        Row: {
          application_id: string | null
          approved_at: string
          commission_duration: string
          commission_rate: number
          company: string | null
          created_at: string
          display_name: string
          email: string
          id: string
          notes: string | null
          payout_details: NonNullable<Json>
          payout_method: string | null
          referral_code: string
          status: string
          updated_at: string
          user_id: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          application_id?: string | null
          approved_at?: string
          commission_duration?: string
          commission_rate?: number
          company?: string | null
          created_at?: string
          display_name: string
          email: string
          id?: string
          notes?: string | null
          payout_details?: NonNullable<Json>
          payout_method?: string | null
          referral_code: string
          status?: string
          updated_at?: string
          user_id: string
          website?: string | null
        }
        Update: {
          application_id?: string | null
          approved_at?: string
          commission_duration?: string
          commission_rate?: number
          company?: string | null
          created_at?: string
          display_name?: string
          email?: string
          id?: string
          notes?: string | null
          payout_details?: NonNullable<Json>
          payout_method?: string | null
          referral_code?: string
          status?: string
          updated_at?: string
          user_id?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_partners_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "affiliate_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_payouts: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          method: string | null
          notes: string | null
          paid_at: string | null
          partner_id: string
          period_end: string | null
          period_start: string | null
          reference: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          method?: string | null
          notes?: string | null
          paid_at?: string | null
          partner_id: string
          period_end?: string | null
          period_start?: string | null
          reference?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          method?: string | null
          notes?: string | null
          paid_at?: string | null
          partner_id?: string
          period_end?: string | null
          period_start?: string | null
          reference?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_payouts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "affiliate_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_referrals: {
        Row: {
          attribution_source: string
          business_id: string | null
          cancelled_at: string | null
          created_at: string
          first_paid_at: string | null
          id: string
          partner_id: string
          promo_code_id: string | null
          referral_code: string
          signed_up_at: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attribution_source?: string
          business_id?: string | null
          cancelled_at?: string | null
          created_at?: string
          first_paid_at?: string | null
          id?: string
          partner_id: string
          promo_code_id?: string | null
          referral_code: string
          signed_up_at?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          attribution_source?: string
          business_id?: string | null
          cancelled_at?: string | null
          created_at?: string
          first_paid_at?: string | null
          id?: string
          partner_id?: string
          promo_code_id?: string | null
          referral_code?: string
          signed_up_at?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_referrals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_referrals_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "affiliate_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_referrals_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance: {
        Row: {
          business_id: string
          created_at: string
          employee_id: string
          id: string
          late_minutes: number
          notes: string | null
          overtime_hours: number
          status: string
          time_in: string | null
          time_out: string | null
          undertime_minutes: number
          work_date: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          employee_id: string
          id?: string
          late_minutes?: number
          notes?: string | null
          overtime_hours?: number
          status?: string
          time_in?: string | null
          time_out?: string | null
          undertime_minutes?: number
          work_date?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          employee_id?: string
          id?: string
          late_minutes?: number
          notes?: string | null
          overtime_hours?: number
          status?: string
          time_in?: string | null
          time_out?: string | null
          undertime_minutes?: number
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          business_id: string
          created_at: string
          document_number: string | null
          id: string
          ip_address: string | null
          module: string
          new_value: Json | null
          old_value: Json | null
          payload_snapshot: Json | null
          record_id: string | null
          user_agent: string | null
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          business_id: string
          created_at?: string
          document_number?: string | null
          id?: string
          ip_address?: string | null
          module: string
          new_value?: Json | null
          old_value?: Json | null
          payload_snapshot?: Json | null
          record_id?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          business_id?: string
          created_at?: string
          document_number?: string | null
          id?: string
          ip_address?: string | null
          module?: string
          new_value?: Json | null
          old_value?: Json | null
          payload_snapshot?: Json | null
          record_id?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      batches: {
        Row: {
          batch_number: string
          business_id: string
          created_at: string
          expiry_date: string | null
          id: string
          lot_number: string | null
          manufactured_date: string | null
          notes: string | null
          product_id: string
          quantity: number
          remaining_quantity: number
          status: string
          supplier_id: string | null
          unit_cost: number
          updated_at: string
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_number: string
          business_id: string
          created_at?: string
          expiry_date?: string | null
          id?: string
          lot_number?: string | null
          manufactured_date?: string | null
          notes?: string | null
          product_id: string
          quantity?: number
          remaining_quantity?: number
          status?: string
          supplier_id?: string | null
          unit_cost?: number
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          batch_number?: string
          business_id?: string
          created_at?: string
          expiry_date?: string | null
          id?: string
          lot_number?: string | null
          manufactured_date?: string | null
          notes?: string | null
          product_id?: string
          quantity?: number
          remaining_quantity?: number
          status?: string
          supplier_id?: string | null
          unit_cost?: number
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "batches_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batches_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batches_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batches_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batches_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      bill_of_materials: {
        Row: {
          business_id: string
          created_at: string
          id: string
          labor_cost: number
          name: string
          notes: string | null
          output_quantity: number
          overhead_cost: number
          product_id: string
          type: string
          updated_at: string
          variant_id: string | null
          waste_percent: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          labor_cost?: number
          name: string
          notes?: string | null
          output_quantity?: number
          overhead_cost?: number
          product_id: string
          type?: string
          updated_at?: string
          variant_id?: string | null
          waste_percent?: number
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          labor_cost?: number
          name?: string
          notes?: string | null
          output_quantity?: number
          overhead_cost?: number
          product_id?: string
          type?: string
          updated_at?: string
          variant_id?: string | null
          waste_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "bill_of_materials_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bill_of_materials_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bill_of_materials_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_checkouts: {
        Row: {
          amount: number
          amount_centavos: number | null
          attempts: number
          business_id: string
          completed_at: string | null
          created_at: string
          created_by: string
          currency: string
          expires_at: string
          failure_code: string | null
          failure_reason: string | null
          id: string
          next_action_url: string | null
          payment_method_type: string | null
          paymongo_customer_id: string | null
          paymongo_invoice_id: string | null
          paymongo_payment_id: string | null
          paymongo_payment_intent_id: string | null
          paymongo_payment_method_id: string | null
          paymongo_subscription_id: string | null
          plan_id: string
          promo_code: string | null
          promo_snapshot: Json | null
          qr_image: string | null
          status: string
          test_mode: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          amount_centavos?: number | null
          attempts?: number
          business_id: string
          completed_at?: string | null
          created_at?: string
          created_by: string
          currency?: string
          expires_at?: string
          failure_code?: string | null
          failure_reason?: string | null
          id?: string
          next_action_url?: string | null
          payment_method_type?: string | null
          paymongo_customer_id?: string | null
          paymongo_invoice_id?: string | null
          paymongo_payment_id?: string | null
          paymongo_payment_intent_id?: string | null
          paymongo_payment_method_id?: string | null
          paymongo_subscription_id?: string | null
          plan_id: string
          promo_code?: string | null
          promo_snapshot?: Json | null
          qr_image?: string | null
          status?: string
          test_mode?: boolean
          updated_at?: string
        }
        Update: {
          amount?: number
          amount_centavos?: number | null
          attempts?: number
          business_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          expires_at?: string
          failure_code?: string | null
          failure_reason?: string | null
          id?: string
          next_action_url?: string | null
          payment_method_type?: string | null
          paymongo_customer_id?: string | null
          paymongo_invoice_id?: string | null
          paymongo_payment_id?: string | null
          paymongo_payment_intent_id?: string | null
          paymongo_payment_method_id?: string | null
          paymongo_subscription_id?: string | null
          plan_id?: string
          promo_code?: string | null
          promo_snapshot?: Json | null
          qr_image?: string | null
          status?: string
          test_mode?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_checkouts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_checkouts_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_invoices: {
        Row: {
          amount: number
          attempt_count: number
          business_id: string
          created_at: string
          currency: string
          description: string | null
          due_date: string | null
          external_invoice_id: string | null
          id: string
          invoice_number: string | null
          next_retry_at: string | null
          paid_at: string | null
          payment_intent_id: string | null
          status: string
          subscription_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          attempt_count?: number
          business_id: string
          created_at?: string
          currency?: string
          description?: string | null
          due_date?: string | null
          external_invoice_id?: string | null
          id?: string
          invoice_number?: string | null
          next_retry_at?: string | null
          paid_at?: string | null
          payment_intent_id?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          attempt_count?: number
          business_id?: string
          created_at?: string
          currency?: string
          description?: string | null
          due_date?: string | null
          external_invoice_id?: string | null
          id?: string
          invoice_number?: string | null
          next_retry_at?: string | null
          paid_at?: string | null
          payment_intent_id?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_invoices_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_invoices_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      bom_items: {
        Row: {
          bom_id: string
          business_id: string
          component_product_id: string | null
          created_at: string
          entered_quantity: number | null
          entered_unit: string | null
          id: string
          quantity: number
          unit: string | null
          variant_id: string | null
          waste_percent: number
        }
        ComputedFields: never
        Insert: {
          bom_id: string
          business_id: string
          component_product_id?: string | null
          created_at?: string
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          quantity?: number
          unit?: string | null
          variant_id?: string | null
          waste_percent?: number
        }
        Update: {
          bom_id?: string
          business_id?: string
          component_product_id?: string | null
          created_at?: string
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          quantity?: number
          unit?: string | null
          variant_id?: string | null
          waste_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "bom_items_bom_id_fkey"
            columns: ["bom_id"]
            isOneToOne: false
            referencedRelation: "bill_of_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bom_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bom_items_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bom_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      bundle_components: {
        Row: {
          bundle_product_id: string
          business_id: string
          component_product_id: string
          created_at: string
          entered_quantity: number | null
          entered_unit: string | null
          id: string
          quantity: number
          unit_cost: number
          variant_id: string | null
          waste_percent: number
        }
        ComputedFields: never
        Insert: {
          bundle_product_id: string
          business_id: string
          component_product_id: string
          created_at?: string
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          quantity?: number
          unit_cost?: number
          variant_id?: string | null
          waste_percent?: number
        }
        Update: {
          bundle_product_id?: string
          business_id?: string
          component_product_id?: string
          created_at?: string
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          quantity?: number
          unit_cost?: number
          variant_id?: string | null
          waste_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "bundle_components_bundle_product_id_fkey"
            columns: ["bundle_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bundle_components_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bundle_components_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bundle_components_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      business_compliance: {
        Row: {
          acknowledgement_certificate_date: string | null
          acknowledgement_certificate_no: string | null
          base_currency: string
          business_address: string | null
          business_id: string
          created_at: string
          invoice_title: string
          is_vat_registered: boolean
          jurisdiction: string
          last_grand_total: number
          legal_name: string | null
          machine_id_no: string | null
          pos_accreditation_no: string | null
          pos_ptu_no: string | null
          pos_serial_no: string | null
          rdo_code: string | null
          statutory_discount_rules: NonNullable<Json>
          timezone: string
          tin: string | null
          tin_branch_code: string | null
          trade_name: string | null
          updated_at: string
          vat_registration_type: string
        }
        ComputedFields: never
        Insert: {
          acknowledgement_certificate_date?: string | null
          acknowledgement_certificate_no?: string | null
          base_currency?: string
          business_address?: string | null
          business_id: string
          created_at?: string
          invoice_title?: string
          is_vat_registered?: boolean
          jurisdiction?: string
          last_grand_total?: number
          legal_name?: string | null
          machine_id_no?: string | null
          pos_accreditation_no?: string | null
          pos_ptu_no?: string | null
          pos_serial_no?: string | null
          rdo_code?: string | null
          statutory_discount_rules?: NonNullable<Json>
          timezone?: string
          tin?: string | null
          tin_branch_code?: string | null
          trade_name?: string | null
          updated_at?: string
          vat_registration_type?: string
        }
        Update: {
          acknowledgement_certificate_date?: string | null
          acknowledgement_certificate_no?: string | null
          base_currency?: string
          business_address?: string | null
          business_id?: string
          created_at?: string
          invoice_title?: string
          is_vat_registered?: boolean
          jurisdiction?: string
          last_grand_total?: number
          legal_name?: string | null
          machine_id_no?: string | null
          pos_accreditation_no?: string | null
          pos_ptu_no?: string | null
          pos_serial_no?: string | null
          rdo_code?: string | null
          statutory_discount_rules?: NonNullable<Json>
          timezone?: string
          tin?: string | null
          tin_branch_code?: string | null
          trade_name?: string | null
          updated_at?: string
          vat_registration_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_compliance_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_onboarding: {
        Row: {
          business_id: string
          completed: boolean
          completed_at: string | null
          created_at: string
          current_step: number
          draft: NonNullable<Json>
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          current_step?: number
          draft?: NonNullable<Json>
          id?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          current_step?: number
          draft?: NonNullable<Json>
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_onboarding_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_settings: {
        Row: {
          allow_negative_stock: boolean
          business_id: string
          costing_method: string
          created_at: string
          discount_limit_percent: number
          enable_alerts: boolean
          enable_assets: boolean
          enable_barcode: boolean
          enable_bom: boolean
          enable_cash_register: boolean
          enable_customer_credit: boolean
          enable_food_costing: boolean
          enable_low_stock_alerts: boolean
          enable_pos: boolean
          enable_production: boolean
          enable_projects: boolean
          enable_purchasing: boolean
          enable_quotes: boolean
          enable_returns: boolean
          enable_sales: boolean
          enable_sales_orders: boolean
          enable_services: boolean
          enable_shipping: boolean
          enable_stock_counts: boolean
          enable_stock_transfers: boolean
          enable_unit_conversion: boolean
          enable_waste: boolean
          expiry_alert_days: number
          extra: NonNullable<Json>
          id: string
          low_stock_rule: string
          max_negative_qty: number | null
          negative_stock_allowed_roles: string[]
          negative_stock_requires_approval: boolean
          payment_methods: NonNullable<Json>
          po_approval_threshold: number
          production_mode: string
          sales_bom_mode: string
          sales_channels: NonNullable<Json>
          sales_inventory_timing: string
          tax_inclusive: boolean
          tax_name: string
          tax_rate: number
          track_batch: boolean
          track_cost: boolean
          track_expiry: boolean
          track_locations: boolean
          track_lot: boolean
          track_quantity: boolean
          track_serial: boolean
          track_variants: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_negative_stock?: boolean
          business_id: string
          costing_method?: string
          created_at?: string
          discount_limit_percent?: number
          enable_alerts?: boolean
          enable_assets?: boolean
          enable_barcode?: boolean
          enable_bom?: boolean
          enable_cash_register?: boolean
          enable_customer_credit?: boolean
          enable_food_costing?: boolean
          enable_low_stock_alerts?: boolean
          enable_pos?: boolean
          enable_production?: boolean
          enable_projects?: boolean
          enable_purchasing?: boolean
          enable_quotes?: boolean
          enable_returns?: boolean
          enable_sales?: boolean
          enable_sales_orders?: boolean
          enable_services?: boolean
          enable_shipping?: boolean
          enable_stock_counts?: boolean
          enable_stock_transfers?: boolean
          enable_unit_conversion?: boolean
          enable_waste?: boolean
          expiry_alert_days?: number
          extra?: NonNullable<Json>
          id?: string
          low_stock_rule?: string
          max_negative_qty?: number | null
          negative_stock_allowed_roles?: string[]
          negative_stock_requires_approval?: boolean
          payment_methods?: NonNullable<Json>
          po_approval_threshold?: number
          production_mode?: string
          sales_bom_mode?: string
          sales_channels?: NonNullable<Json>
          sales_inventory_timing?: string
          tax_inclusive?: boolean
          tax_name?: string
          tax_rate?: number
          track_batch?: boolean
          track_cost?: boolean
          track_expiry?: boolean
          track_locations?: boolean
          track_lot?: boolean
          track_quantity?: boolean
          track_serial?: boolean
          track_variants?: boolean
          updated_at?: string
        }
        Update: {
          allow_negative_stock?: boolean
          business_id?: string
          costing_method?: string
          created_at?: string
          discount_limit_percent?: number
          enable_alerts?: boolean
          enable_assets?: boolean
          enable_barcode?: boolean
          enable_bom?: boolean
          enable_cash_register?: boolean
          enable_customer_credit?: boolean
          enable_food_costing?: boolean
          enable_low_stock_alerts?: boolean
          enable_pos?: boolean
          enable_production?: boolean
          enable_projects?: boolean
          enable_purchasing?: boolean
          enable_quotes?: boolean
          enable_returns?: boolean
          enable_sales?: boolean
          enable_sales_orders?: boolean
          enable_services?: boolean
          enable_shipping?: boolean
          enable_stock_counts?: boolean
          enable_stock_transfers?: boolean
          enable_unit_conversion?: boolean
          enable_waste?: boolean
          expiry_alert_days?: number
          extra?: NonNullable<Json>
          id?: string
          low_stock_rule?: string
          max_negative_qty?: number | null
          negative_stock_allowed_roles?: string[]
          negative_stock_requires_approval?: boolean
          payment_methods?: NonNullable<Json>
          po_approval_threshold?: number
          production_mode?: string
          sales_bom_mode?: string
          sales_channels?: NonNullable<Json>
          sales_inventory_timing?: string
          tax_inclusive?: boolean
          tax_name?: string
          tax_rate?: number
          track_batch?: boolean
          track_cost?: boolean
          track_expiry?: boolean
          track_locations?: boolean
          track_lot?: boolean
          track_quantity?: boolean
          track_serial?: boolean
          track_variants?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          address: string | null
          brand_color: string | null
          country: string | null
          created_at: string
          created_by: string
          currency: string
          email: string | null
          id: string
          industry: string | null
          invoice_terms: string | null
          logo_url: string | null
          name: string
          phone: string | null
          slug: string | null
          tax_rate: number
          timezone: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          brand_color?: string | null
          country?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          email?: string | null
          id?: string
          industry?: string | null
          invoice_terms?: string | null
          logo_url?: string | null
          name: string
          phone?: string | null
          slug?: string | null
          tax_rate?: number
          timezone?: string
          type?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          brand_color?: string | null
          country?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          email?: string | null
          id?: string
          industry?: string | null
          invoice_terms?: string | null
          logo_url?: string | null
          name?: string
          phone?: string | null
          slug?: string | null
          tax_rate?: number
          timezone?: string
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      cash_registers: {
        Row: {
          actual_cash: number | null
          assigned_user: string | null
          business_id: string
          closed_at: string | null
          created_at: string
          created_by: string | null
          expected_cash: number | null
          id: string
          location_id: string | null
          machine_id_no: string | null
          name: string
          notes: string | null
          opened_at: string
          opening_cash: number
          pos_ptu_no: string | null
          serial_number: string | null
          status: string
          updated_at: string
          variance: number | null
          variance_reason: string | null
        }
        ComputedFields: never
        Insert: {
          actual_cash?: number | null
          assigned_user?: string | null
          business_id: string
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          expected_cash?: number | null
          id?: string
          location_id?: string | null
          machine_id_no?: string | null
          name: string
          notes?: string | null
          opened_at?: string
          opening_cash?: number
          pos_ptu_no?: string | null
          serial_number?: string | null
          status?: string
          updated_at?: string
          variance?: number | null
          variance_reason?: string | null
        }
        Update: {
          actual_cash?: number | null
          assigned_user?: string | null
          business_id?: string
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          expected_cash?: number | null
          id?: string
          location_id?: string | null
          machine_id_no?: string | null
          name?: string
          notes?: string | null
          opened_at?: string
          opening_cash?: number
          pos_ptu_no?: string | null
          serial_number?: string | null
          status?: string
          updated_at?: string
          variance?: number | null
          variance_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_registers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_registers_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_transactions: {
        Row: {
          amount: number
          business_id: string
          category: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          reference: string | null
          transaction_date: string
          type: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          reference?: string | null
          transaction_date?: string
          type?: string
        }
        Update: {
          amount?: number
          business_id?: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          reference?: string | null
          transaction_date?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_transactions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          attribute_schema: NonNullable<Json>
          business_id: string
          created_at: string
          description: string | null
          id: string
          name: string
          parent_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attribute_schema?: NonNullable<Json>
          business_id: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          parent_id?: string | null
          updated_at?: string
        }
        Update: {
          attribute_schema?: NonNullable<Json>
          business_id?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      commerce_allocations: {
        Row: {
          buffer_qty: number
          business_id: string
          created_at: string
          id: string
          listing_id: string
          max_publish_qty: number | null
          mode: string
          updated_at: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          buffer_qty?: number
          business_id: string
          created_at?: string
          id?: string
          listing_id: string
          max_publish_qty?: number | null
          mode?: string
          updated_at?: string
          warehouse_id: string
        }
        Update: {
          buffer_qty?: number
          business_id?: string
          created_at?: string
          id?: string
          listing_id?: string
          max_publish_qty?: number | null
          mode?: string
          updated_at?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commerce_allocations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_allocations_listing_id_business_id_fkey"
            columns: ["listing_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_listings"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "commerce_allocations_warehouse_id_business_id_fkey"
            columns: ["warehouse_id", "business_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      commerce_connections: {
        Row: {
          business_id: string
          connected_by: string | null
          created_at: string
          display_name: string | null
          external_store_id: string
          id: string
          last_error: string | null
          provider: string
          scopes: string[]
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          connected_by?: string | null
          created_at?: string
          display_name?: string | null
          external_store_id: string
          id?: string
          last_error?: string | null
          provider: string
          scopes?: string[]
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          connected_by?: string | null
          created_at?: string
          display_name?: string | null
          external_store_id?: string
          id?: string
          last_error?: string | null
          provider?: string
          scopes?: string[]
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "commerce_connections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      commerce_credentials: {
        Row: {
          business_id: string
          connection_id: string
          created_at: string
          expires_at: string | null
          key_version: number
          revoked_at: string | null
          secret_ref: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          connection_id: string
          created_at?: string
          expires_at?: string | null
          key_version?: number
          revoked_at?: string | null
          secret_ref: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          connection_id?: string
          created_at?: string
          expires_at?: string | null
          key_version?: number
          revoked_at?: string | null
          secret_ref?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "commerce_credentials_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_credentials_connection_business_fk"
            columns: ["connection_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_connections"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "commerce_credentials_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: true
            referencedRelation: "commerce_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      commerce_listings: {
        Row: {
          business_id: string
          connection_id: string
          created_at: string
          external_product_id: string
          external_sku: string | null
          external_variant_id: string
          id: string
          product_id: string | null
          status: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          connection_id: string
          created_at?: string
          external_product_id: string
          external_sku?: string | null
          external_variant_id: string
          id?: string
          product_id?: string | null
          status?: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          connection_id?: string
          created_at?: string
          external_product_id?: string
          external_sku?: string | null
          external_variant_id?: string
          id?: string
          product_id?: string | null
          status?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commerce_listings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_listings_connection_id_business_id_fkey"
            columns: ["connection_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_connections"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "commerce_listings_product_id_business_id_fkey"
            columns: ["product_id", "business_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "commerce_listings_variant_id_business_id_product_id_fkey"
            columns: ["variant_id", "business_id", "product_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id", "business_id", "product_id"]
          },
        ]
      }
      commerce_order_payloads: {
        Row: {
          business_id: string
          created_at: string
          customer_snapshot: Json | null
          external_order_id: string
          raw_snapshot: NonNullable<Json>
          shipping_snapshot: Json | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          customer_snapshot?: Json | null
          external_order_id: string
          raw_snapshot: NonNullable<Json>
          shipping_snapshot?: Json | null
        }
        Update: {
          business_id?: string
          created_at?: string
          customer_snapshot?: Json | null
          external_order_id?: string
          raw_snapshot?: NonNullable<Json>
          shipping_snapshot?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "commerce_order_payloads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_order_payloads_external_order_id_business_id_fkey"
            columns: ["external_order_id", "business_id"]
            isOneToOne: false
            referencedRelation: "external_orders"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      commerce_sync_job_payloads: {
        Row: {
          business_id: string
          job_id: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          business_id: string
          job_id: string
          payload?: NonNullable<Json>
        }
        Update: {
          business_id?: string
          job_id?: string
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "commerce_sync_job_payloads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_sync_job_payloads_job_id_business_id_fkey"
            columns: ["job_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_sync_jobs"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      commerce_sync_jobs: {
        Row: {
          attempts: number
          business_id: string
          connection_id: string
          created_at: string
          id: string
          idempotency_key: string
          kind: string
          last_error: string | null
          max_attempts: number
          next_run_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          business_id: string
          connection_id: string
          created_at?: string
          id?: string
          idempotency_key: string
          kind: string
          last_error?: string | null
          max_attempts?: number
          next_run_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          business_id?: string
          connection_id?: string
          created_at?: string
          id?: string
          idempotency_key?: string
          kind?: string
          last_error?: string | null
          max_attempts?: number
          next_run_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "commerce_sync_jobs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_sync_jobs_connection_id_business_id_fkey"
            columns: ["connection_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_connections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      commerce_webhook_inbox: {
        Row: {
          attempts: number
          business_id: string
          connection_id: string
          id: string
          last_error: string | null
          processed_at: string | null
          provider: string
          provider_event_id: string
          received_at: string
          signature_verified: boolean
          status: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          business_id: string
          connection_id: string
          id?: string
          last_error?: string | null
          processed_at?: string | null
          provider: string
          provider_event_id: string
          received_at?: string
          signature_verified?: boolean
          status?: string
          topic: string
        }
        Update: {
          attempts?: number
          business_id?: string
          connection_id?: string
          id?: string
          last_error?: string | null
          processed_at?: string | null
          provider?: string
          provider_event_id?: string
          received_at?: string
          signature_verified?: boolean
          status?: string
          topic?: string
        }
        Relationships: [
          {
            foreignKeyName: "commerce_webhook_inbox_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_webhook_inbox_connection_id_business_id_fkey"
            columns: ["connection_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_connections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      commerce_webhook_payloads: {
        Row: {
          business_id: string
          created_at: string
          event_id: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          event_id: string
          payload: NonNullable<Json>
        }
        Update: {
          business_id?: string
          created_at?: string
          event_id?: string
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "commerce_webhook_payloads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commerce_webhook_payloads_event_id_business_id_fkey"
            columns: ["event_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_webhook_inbox"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      cost_history: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          method: string
          new_cost: number
          old_cost: number | null
          product_id: string
          reason: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string
          new_cost: number
          old_cost?: number | null
          product_id: string
          reason?: string | null
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string
          new_cost?: number
          old_cost?: number | null
          product_id?: string
          reason?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cost_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cost_history_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cost_history_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          balance: number
          business_id: string
          city: string | null
          code: string | null
          country: string | null
          created_at: string
          credit_limit: number
          currency: string | null
          email: string | null
          id: string
          is_walk_in: boolean
          name: string
          notes: string | null
          payment_terms: string | null
          phone: string | null
          price_tier: string | null
          province: string | null
          status: string
          tax_id: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          balance?: number
          business_id: string
          city?: string | null
          code?: string | null
          country?: string | null
          created_at?: string
          credit_limit?: number
          currency?: string | null
          email?: string | null
          id?: string
          is_walk_in?: boolean
          name: string
          notes?: string | null
          payment_terms?: string | null
          phone?: string | null
          price_tier?: string | null
          province?: string | null
          status?: string
          tax_id?: string | null
          type?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          balance?: number
          business_id?: string
          city?: string | null
          code?: string | null
          country?: string | null
          created_at?: string
          credit_limit?: number
          currency?: string | null
          email?: string | null
          id?: string
          is_walk_in?: boolean
          name?: string
          notes?: string | null
          payment_terms?: string | null
          phone?: string | null
          price_tier?: string | null
          province?: string | null
          status?: string
          tax_id?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_sequences: {
        Row: {
          business_id: string
          id: string
          last_number: number
          prefix: string
          scope_id: string | null
          scope_key: string | null
          scope_type: string
          year: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          id?: string
          last_number?: number
          prefix: string
          scope_id?: string | null
          scope_key?: never
          scope_type?: string
          year: number
        }
        Update: {
          business_id?: string
          id?: string
          last_number?: number
          prefix?: string
          scope_id?: string | null
          scope_key?: never
          scope_type?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "doc_sequences_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      document_series: {
        Row: {
          business_id: string
          channel: string
          created_at: string
          current_number: number
          date_issued: string | null
          id: string
          is_active: boolean
          padding: number
          prefix: string
          ptu_or_cas_permit_no: string | null
          terminal_id: string | null
          updated_at: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          channel: string
          created_at?: string
          current_number?: number
          date_issued?: string | null
          id?: string
          is_active?: boolean
          padding?: number
          prefix: string
          ptu_or_cas_permit_no?: string | null
          terminal_id?: string | null
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          business_id?: string
          channel?: string
          created_at?: string
          current_number?: number
          date_issued?: string | null
          id?: string
          is_active?: boolean
          padding?: number
          prefix?: string
          ptu_or_cas_permit_no?: string | null
          terminal_id?: string | null
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "document_series_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_government_ids: {
        Row: {
          business_id: string
          ciphertext: string
          country_code: string
          created_at: string
          employee_id: string
          id: string
          id_type: string
          key_id: string
          masked_last4: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          ciphertext: string
          country_code: string
          created_at?: string
          employee_id: string
          id?: string
          id_type: string
          key_id: string
          masked_last4: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          business_id?: string
          ciphertext?: string
          country_code?: string
          created_at?: string
          employee_id?: string
          id?: string
          id_type?: string
          key_id?: string
          masked_last4?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_government_ids_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_government_ids_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          address: string | null
          business_id: string
          created_at: string
          department: string | null
          email: string | null
          emergency_contact: string | null
          emergency_phone: string | null
          employee_code: string | null
          full_name: string
          hire_date: string | null
          id: string
          phone: string | null
          position: string | null
          rate_type: string
          salary: number
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          business_id: string
          created_at?: string
          department?: string | null
          email?: string | null
          emergency_contact?: string | null
          emergency_phone?: string | null
          employee_code?: string | null
          full_name: string
          hire_date?: string | null
          id?: string
          phone?: string | null
          position?: string | null
          rate_type?: string
          salary?: number
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          address?: string | null
          business_id?: string
          created_at?: string
          department?: string | null
          email?: string | null
          emergency_contact?: string | null
          emergency_phone?: string | null
          employee_code?: string | null
          full_name?: string
          hire_date?: string | null
          id?: string
          phone?: string | null
          position?: string | null
          rate_type?: string
          salary?: number
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      employments: {
        Row: {
          backfill_batch_id: string | null
          business_id: string
          created_at: string
          created_by_backfill: boolean
          employee_id: string
          hire_date: string | null
          id: string
          is_primary: boolean
          legal_entity_id: string
          pay_frequency: string
          tax_residency: string | null
          termination_date: string | null
          updated_at: string
          work_country: string | null
        }
        ComputedFields: never
        Insert: {
          backfill_batch_id?: string | null
          business_id: string
          created_at?: string
          created_by_backfill?: boolean
          employee_id: string
          hire_date?: string | null
          id?: string
          is_primary?: boolean
          legal_entity_id: string
          pay_frequency?: string
          tax_residency?: string | null
          termination_date?: string | null
          updated_at?: string
          work_country?: string | null
        }
        Update: {
          backfill_batch_id?: string | null
          business_id?: string
          created_at?: string
          created_by_backfill?: boolean
          employee_id?: string
          hire_date?: string | null
          id?: string
          is_primary?: boolean
          legal_entity_id?: string
          pay_frequency?: string
          tax_residency?: string | null
          termination_date?: string | null
          updated_at?: string
          work_country?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employments_legal_entity_id_fkey"
            columns: ["legal_entity_id"]
            isOneToOne: false
            referencedRelation: "legal_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          attachment_url: string | null
          business_id: string
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          expense_date: string
          id: string
          is_recurring: boolean
          payment_method: string
          recurrence: string | null
          status: string
          updated_at: string
          vendor: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          attachment_url?: string | null
          business_id: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          expense_date?: string
          id?: string
          is_recurring?: boolean
          payment_method?: string
          recurrence?: string | null
          status?: string
          updated_at?: string
          vendor?: string | null
        }
        Update: {
          amount?: number
          attachment_url?: string | null
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          expense_date?: string
          id?: string
          is_recurring?: boolean
          payment_method?: string
          recurrence?: string | null
          status?: string
          updated_at?: string
          vendor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      external_order_lines: {
        Row: {
          business_id: string
          created_at: string
          discount_type: string
          external_line_id: string
          external_order_id: string
          id: string
          line_discount: number
          listing_id: string | null
          product_id: string | null
          quantity: number
          unit_price: number
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          discount_type?: string
          external_line_id: string
          external_order_id: string
          id?: string
          line_discount?: number
          listing_id?: string | null
          product_id?: string | null
          quantity: number
          unit_price: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          discount_type?: string
          external_line_id?: string
          external_order_id?: string
          id?: string
          line_discount?: number
          listing_id?: string | null
          product_id?: string | null
          quantity?: number
          unit_price?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_order_lines_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_order_lines_external_order_id_business_id_fkey"
            columns: ["external_order_id", "business_id"]
            isOneToOne: false
            referencedRelation: "external_orders"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_order_lines_listing_id_business_id_fkey"
            columns: ["listing_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_listings"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_order_lines_product_id_business_id_fkey"
            columns: ["product_id", "business_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_order_lines_variant_id_business_id_product_id_fkey"
            columns: ["variant_id", "business_id", "product_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id", "business_id", "product_id"]
          },
          {
            foreignKeyName: "external_order_lines_warehouse_id_business_id_fkey"
            columns: ["warehouse_id", "business_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      external_orders: {
        Row: {
          business_id: string
          connection_id: string
          created_at: string
          currency: string
          customer_id: string | null
          discount_type: string
          exchange_rate: number
          external_discount: number
          external_order_id: string
          external_subtotal: number
          external_tax: number
          external_total: number
          hold_reason: string | null
          id: string
          last_error: string | null
          payment_method: string | null
          payment_status: string
          reservation_expires_at: string | null
          sale_id: string | null
          shipping_amount: number
          status: string
          tax_inclusive: boolean
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          connection_id: string
          created_at?: string
          currency: string
          customer_id?: string | null
          discount_type?: string
          exchange_rate: number
          external_discount?: number
          external_order_id: string
          external_subtotal: number
          external_tax?: number
          external_total: number
          hold_reason?: string | null
          id?: string
          last_error?: string | null
          payment_method?: string | null
          payment_status?: string
          reservation_expires_at?: string | null
          sale_id?: string | null
          shipping_amount?: number
          status?: string
          tax_inclusive?: boolean
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          connection_id?: string
          created_at?: string
          currency?: string
          customer_id?: string | null
          discount_type?: string
          exchange_rate?: number
          external_discount?: number
          external_order_id?: string
          external_subtotal?: number
          external_tax?: number
          external_total?: number
          hold_reason?: string | null
          id?: string
          last_error?: string | null
          payment_method?: string | null
          payment_status?: string
          reservation_expires_at?: string | null
          sale_id?: string | null
          shipping_amount?: number
          status?: string
          tax_inclusive?: boolean
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_orders_connection_id_business_id_fkey"
            columns: ["connection_id", "business_id"]
            isOneToOne: false
            referencedRelation: "commerce_connections"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_orders_customer_id_business_id_fkey"
            columns: ["customer_id", "business_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_orders_sale_id_business_id_fkey"
            columns: ["sale_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_orders_sale_id_business_id_fkey"
            columns: ["sale_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "external_orders_warehouse_id_business_id_fkey"
            columns: ["warehouse_id", "business_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      goods_receipt_items: {
        Row: {
          accepted_quantity: number
          batch_number: string | null
          business_id: string
          condition: string | null
          created_at: string
          damaged_quantity: number
          entered_damaged_quantity: number | null
          entered_received_quantity: number | null
          entered_rejected_quantity: number | null
          entered_unit: string | null
          expiry_date: string | null
          id: string
          manufactured_date: string | null
          notes: string | null
          ordered_quantity: number
          product_id: string
          purchase_order_item_id: string | null
          receipt_id: string
          received_quantity: number
          rejected_quantity: number
          serial_numbers: string[] | null
          unit: string | null
          unit_cost: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_quantity?: number
          batch_number?: string | null
          business_id: string
          condition?: string | null
          created_at?: string
          damaged_quantity?: number
          entered_damaged_quantity?: number | null
          entered_received_quantity?: number | null
          entered_rejected_quantity?: number | null
          entered_unit?: string | null
          expiry_date?: string | null
          id?: string
          manufactured_date?: string | null
          notes?: string | null
          ordered_quantity?: number
          product_id: string
          purchase_order_item_id?: string | null
          receipt_id: string
          received_quantity?: number
          rejected_quantity?: number
          serial_numbers?: string[] | null
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
        }
        Update: {
          accepted_quantity?: number
          batch_number?: string | null
          business_id?: string
          condition?: string | null
          created_at?: string
          damaged_quantity?: number
          entered_damaged_quantity?: number | null
          entered_received_quantity?: number | null
          entered_rejected_quantity?: number | null
          entered_unit?: string | null
          expiry_date?: string | null
          id?: string
          manufactured_date?: string | null
          notes?: string | null
          ordered_quantity?: number
          product_id?: string
          purchase_order_item_id?: string | null
          receipt_id?: string
          received_quantity?: number
          rejected_quantity?: number
          serial_numbers?: string[] | null
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "goods_receipt_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_items_purchase_order_item_id_fkey"
            columns: ["purchase_order_item_id"]
            isOneToOne: false
            referencedRelation: "purchase_order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_items_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "goods_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      goods_receipts: {
        Row: {
          attachment_url: string | null
          business_id: string
          confirmed_at: string | null
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          purchase_order_id: string | null
          receipt_date: string
          receipt_number: string
          received_by: string | null
          received_by_name: string | null
          reference: string | null
          status: string
          supplier_id: string | null
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_url?: string | null
          business_id: string
          confirmed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          purchase_order_id?: string | null
          receipt_date?: string
          receipt_number: string
          received_by?: string | null
          received_by_name?: string | null
          reference?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          attachment_url?: string | null
          business_id?: string
          confirmed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          purchase_order_id?: string | null
          receipt_date?: string
          receipt_number?: string
          received_by?: string | null
          received_by_name?: string | null
          reference?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "goods_receipts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipts_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipts_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipts_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      held_orders: {
        Row: {
          business_id: string
          cart: NonNullable<Json>
          created_at: string
          customer_id: string | null
          held_by: string | null
          id: string
          label: string | null
          location_id: string | null
          meta: NonNullable<Json>
          register_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          cart?: NonNullable<Json>
          created_at?: string
          customer_id?: string | null
          held_by?: string | null
          id?: string
          label?: string | null
          location_id?: string | null
          meta?: NonNullable<Json>
          register_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          cart?: NonNullable<Json>
          created_at?: string
          customer_id?: string | null
          held_by?: string | null
          id?: string
          label?: string | null
          location_id?: string | null
          meta?: NonNullable<Json>
          register_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "held_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "held_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "held_orders_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "held_orders_register_id_fkey"
            columns: ["register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_balances: {
        Row: {
          average_cost: number
          batch_id: string | null
          business_id: string
          created_at: string
          id: string
          product_id: string
          quantity: number
          reserved_quantity: number
          updated_at: string
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          average_cost?: number
          batch_id?: string | null
          business_id: string
          created_at?: string
          id?: string
          product_id: string
          quantity?: number
          reserved_quantity?: number
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          average_cost?: number
          batch_id?: string | null
          business_id?: string
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          reserved_quantity?: number
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_balances_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_balances_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_balances_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_balances_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_balances_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_cost_layers: {
        Row: {
          business_id: string
          created_at: string
          id: string
          movement_id: string | null
          product_id: string
          quantity: number
          remaining_quantity: number
          unit_cost: number
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          movement_id?: string | null
          product_id: string
          quantity: number
          remaining_quantity: number
          unit_cost?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          movement_id?: string | null
          product_id?: string
          quantity?: number
          remaining_quantity?: number
          unit_cost?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_cost_layers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_cost_layers_movement_id_fkey"
            columns: ["movement_id"]
            isOneToOne: false
            referencedRelation: "inventory_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_cost_layers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_cost_layers_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_cost_layers_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          approved_by: string | null
          base_quantity: number | null
          batch_id: string | null
          batch_number: string | null
          business_id: string
          caused_negative_stock: boolean
          created_at: string
          created_by: string | null
          entered_quantity: number | null
          entered_unit: string | null
          id: string
          movement_date: string
          notes: string | null
          product_id: string
          quantity: number
          reason: string | null
          reference: string | null
          reference_id: string | null
          reference_type: string | null
          serial_id: string | null
          to_warehouse_id: string | null
          total_cost: number | null
          type: string
          unit: string | null
          unit_cost: number
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          base_quantity?: number | null
          batch_id?: string | null
          batch_number?: string | null
          business_id: string
          caused_negative_stock?: boolean
          created_at?: string
          created_by?: string | null
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          movement_date?: string
          notes?: string | null
          product_id: string
          quantity: number
          reason?: string | null
          reference?: string | null
          reference_id?: string | null
          reference_type?: string | null
          serial_id?: string | null
          to_warehouse_id?: string | null
          total_cost?: number | null
          type: string
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          approved_by?: string | null
          base_quantity?: number | null
          batch_id?: string | null
          batch_number?: string | null
          business_id?: string
          caused_negative_stock?: boolean
          created_at?: string
          created_by?: string | null
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          movement_date?: string
          notes?: string | null
          product_id?: string
          quantity?: number
          reason?: string | null
          reference?: string | null
          reference_id?: string | null
          reference_type?: string | null
          serial_id?: string | null
          to_warehouse_id?: string | null
          total_cost?: number | null
          type?: string
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_serial_id_fkey"
            columns: ["serial_id"]
            isOneToOne: false
            referencedRelation: "serial_numbers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_to_warehouse_id_fkey"
            columns: ["to_warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_reservations: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          product_id: string
          quantity: number
          sale_id: string | null
          status: string
          updated_at: string
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          product_id: string
          quantity: number
          sale_id?: string | null
          status?: string
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          product_id?: string
          quantity?: number
          sale_id?: string | null
          status?: string
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_reservations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_reservations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_reservations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_reservations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_reservations_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_reservations_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          balance: number | null
          business_id: string
          created_at: string
          customer_id: string | null
          customer_name_snapshot: string | null
          customer_tin_snapshot: string | null
          discount: number
          document_status: string
          due_date: string | null
          gross_amount: number | null
          id: string
          invoice_number: string
          issue_date: string
          notes: string | null
          paid: number
          parent_invoice_id: string | null
          sale_id: string | null
          status: string
          subtotal: number
          tax: number
          taxable_amount: number | null
          terms: string | null
          total: number
          updated_at: string
          vat_amount: number
          vat_exempt_amount: number
          void_reason: string | null
          voided_at: string | null
          zero_rated_amount: number
        }
        ComputedFields: never
        Insert: {
          balance?: never
          business_id: string
          created_at?: string
          customer_id?: string | null
          customer_name_snapshot?: string | null
          customer_tin_snapshot?: string | null
          discount?: number
          document_status?: string
          due_date?: string | null
          gross_amount?: number | null
          id?: string
          invoice_number: string
          issue_date?: string
          notes?: string | null
          paid?: number
          parent_invoice_id?: string | null
          sale_id?: string | null
          status?: string
          subtotal?: number
          tax?: number
          taxable_amount?: number | null
          terms?: string | null
          total?: number
          updated_at?: string
          vat_amount?: number
          vat_exempt_amount?: number
          void_reason?: string | null
          voided_at?: string | null
          zero_rated_amount?: number
        }
        Update: {
          balance?: never
          business_id?: string
          created_at?: string
          customer_id?: string | null
          customer_name_snapshot?: string | null
          customer_tin_snapshot?: string | null
          discount?: number
          document_status?: string
          due_date?: string | null
          gross_amount?: number | null
          id?: string
          invoice_number?: string
          issue_date?: string
          notes?: string | null
          paid?: number
          parent_invoice_id?: string | null
          sale_id?: string | null
          status?: string
          subtotal?: number
          tax?: number
          taxable_amount?: number | null
          terms?: string | null
          total?: number
          updated_at?: string
          vat_amount?: number
          vat_exempt_amount?: number
          void_reason?: string | null
          voided_at?: string | null
          zero_rated_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoices_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_parent_invoice_id_fkey"
            columns: ["parent_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      kpis: {
        Row: {
          business_id: string
          created_at: string
          formula: string | null
          id: string
          name: string
          target: number | null
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          formula?: string | null
          id?: string
          name: string
          target?: number | null
          unit?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          formula?: string | null
          id?: string
          name?: string
          target?: number | null
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kpis_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      legal_entities: {
        Row: {
          backfill_batch_id: string | null
          business_id: string
          code: string
          country_code: string | null
          created_at: string
          created_by_backfill: boolean
          currency_code: string | null
          fiscal_year_start_day: number
          fiscal_year_start_month: number
          id: string
          is_default: boolean
          legal_name: string
          locale: string | null
          tax_id_encrypted: string | null
          tax_id_key_id: string | null
          tax_id_last4: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          backfill_batch_id?: string | null
          business_id: string
          code?: string
          country_code?: string | null
          created_at?: string
          created_by_backfill?: boolean
          currency_code?: string | null
          fiscal_year_start_day?: number
          fiscal_year_start_month?: number
          id?: string
          is_default?: boolean
          legal_name: string
          locale?: string | null
          tax_id_encrypted?: string | null
          tax_id_key_id?: string | null
          tax_id_last4?: string | null
          updated_at?: string
        }
        Update: {
          backfill_batch_id?: string | null
          business_id?: string
          code?: string
          country_code?: string | null
          created_at?: string
          created_by_backfill?: boolean
          currency_code?: string | null
          fiscal_year_start_day?: number
          fiscal_year_start_month?: number
          id?: string
          is_default?: boolean
          legal_name?: string
          locale?: string | null
          tax_id_encrypted?: string | null
          tax_id_key_id?: string | null
          tax_id_last4?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "legal_entities_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      negative_stock_approvals: {
        Row: {
          approved_at: string
          approved_by: string
          business_id: string
          sale_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approved_by: string
          business_id: string
          sale_id: string
        }
        Update: {
          approved_at?: string
          approved_by?: string
          business_id?: string
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "negative_stock_approvals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "negative_stock_approvals_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "negative_stock_approvals_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      negative_stock_pin_attempts: {
        Row: {
          attempted_by: string
          business_id: string
          failed_attempts: number
          locked_until: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_by: string
          business_id: string
          failed_attempts?: number
          locked_until?: string | null
        }
        Update: {
          attempted_by?: string
          business_id?: string
          failed_attempts?: number
          locked_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "negative_stock_pin_attempts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      negative_stock_pin_credentials: {
        Row: {
          business_id: string
          pin_hash: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          pin_hash: string
          updated_at?: string
          user_id: string
        }
        Update: {
          business_id?: string
          pin_hash?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "negative_stock_pin_credentials_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          business_id: string
          created_at: string
          id: string
          is_read: boolean
          link: string | null
          message: string | null
          title: string
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          message?: string | null
          title: string
          type?: string
          user_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          message?: string | null
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_series: {
        Row: {
          business_id: string
          current_number: number
          padding: number
          prefix: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          current_number?: number
          padding?: number
          prefix?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          current_number?: number
          padding?: number
          prefix?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_series_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll: {
        Row: {
          allowances: number
          basic_pay: number
          business_id: string
          created_at: string
          cross_border_warning: string | null
          currency_code: string | null
          deductions: number
          employee_id: string
          employment_id: string | null
          finalized_at: string | null
          holiday_pay: number
          id: string
          is_legacy: boolean
          legal_entity_id: string | null
          loans: number
          net_pay: number
          overtime_pay: number
          period_end: string
          period_start: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowances?: number
          basic_pay?: number
          business_id: string
          created_at?: string
          cross_border_warning?: string | null
          currency_code?: string | null
          deductions?: number
          employee_id: string
          employment_id?: string | null
          finalized_at?: string | null
          holiday_pay?: number
          id?: string
          is_legacy?: boolean
          legal_entity_id?: string | null
          loans?: number
          net_pay?: number
          overtime_pay?: number
          period_end: string
          period_start: string
          status?: string
          updated_at?: string
        }
        Update: {
          allowances?: number
          basic_pay?: number
          business_id?: string
          created_at?: string
          cross_border_warning?: string | null
          currency_code?: string | null
          deductions?: number
          employee_id?: string
          employment_id?: string | null
          finalized_at?: string | null
          holiday_pay?: number
          id?: string
          is_legacy?: boolean
          legal_entity_id?: string | null
          loans?: number
          net_pay?: number
          overtime_pay?: number
          period_end?: string
          period_start?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_employment_id_fkey"
            columns: ["employment_id"]
            isOneToOne: false
            referencedRelation: "employments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_legal_entity_id_fkey"
            columns: ["legal_entity_id"]
            isOneToOne: false
            referencedRelation: "legal_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_profiles: {
        Row: {
          backfill_batch_id: string | null
          business_id: string
          component_flags: NonNullable<Json>
          country_pack_version: string | null
          created_at: string
          created_by_backfill: boolean
          employment_id: string
          id: string
          labels: NonNullable<Json>
          legacy_source: string | null
          manual_overrides: NonNullable<Json>
          statutory_mode: string
          tax_status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          backfill_batch_id?: string | null
          business_id: string
          component_flags?: NonNullable<Json>
          country_pack_version?: string | null
          created_at?: string
          created_by_backfill?: boolean
          employment_id: string
          id?: string
          labels?: NonNullable<Json>
          legacy_source?: string | null
          manual_overrides?: NonNullable<Json>
          statutory_mode?: string
          tax_status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          backfill_batch_id?: string | null
          business_id?: string
          component_flags?: NonNullable<Json>
          country_pack_version?: string | null
          created_at?: string
          created_by_backfill?: boolean
          employment_id?: string
          id?: string
          labels?: NonNullable<Json>
          legacy_source?: string | null
          manual_overrides?: NonNullable<Json>
          statutory_mode?: string
          tax_status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_profiles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_profiles_employment_id_fkey"
            columns: ["employment_id"]
            isOneToOne: true
            referencedRelation: "employments"
            referencedColumns: ["id"]
          },
        ]
      }
      payslip_lines: {
        Row: {
          amount_minor: number
          business_id: string
          component_code: string
          created_at: string
          currency_code: string
          currency_minor_unit: number
          employment_id: string | null
          id: string
          is_finalized: boolean
          is_manual_override: boolean
          label: string
          metadata_json: NonNullable<Json>
          payroll_id: string
          ruleset_id: string | null
          side: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          business_id: string
          component_code: string
          created_at?: string
          currency_code: string
          currency_minor_unit?: number
          employment_id?: string | null
          id?: string
          is_finalized?: boolean
          is_manual_override?: boolean
          label: string
          metadata_json?: NonNullable<Json>
          payroll_id: string
          ruleset_id?: string | null
          side: string
        }
        Update: {
          amount_minor?: number
          business_id?: string
          component_code?: string
          created_at?: string
          currency_code?: string
          currency_minor_unit?: number
          employment_id?: string | null
          id?: string
          is_finalized?: boolean
          is_manual_override?: boolean
          label?: string
          metadata_json?: NonNullable<Json>
          payroll_id?: string
          ruleset_id?: string | null
          side?: string
        }
        Relationships: [
          {
            foreignKeyName: "payslip_lines_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payslip_lines_employment_id_fkey"
            columns: ["employment_id"]
            isOneToOne: false
            referencedRelation: "employments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payslip_lines_payroll_id_fkey"
            columns: ["payroll_id"]
            isOneToOne: false
            referencedRelation: "payroll"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payslip_lines_ruleset_id_fkey"
            columns: ["ruleset_id"]
            isOneToOne: false
            referencedRelation: "statutory_rulesets"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_entitlements: {
        Row: {
          created_at: string
          enabled: boolean
          feature_key: string
          id: string
          limit_value: number | null
          plan_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          feature_key: string
          id?: string
          limit_value?: number | null
          plan_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          feature_key?: string
          id?: string
          limit_value?: number | null
          plan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_entitlements_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admin_allowlist: {
        Row: {
          created_at: string
          email: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          note?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      platform_admin_audit: {
        Row: {
          action: string
          created_at: string
          detail: Json | null
          email: string | null
          id: string
          ip_address: string | null
          success: boolean
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          detail?: Json | null
          email?: string | null
          id?: string
          ip_address?: string | null
          success?: boolean
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          detail?: Json | null
          email?: string | null
          id?: string
          ip_address?: string | null
          success?: boolean
          user_id?: string | null
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          created_at: string
          role: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      pos_qrph_payments: {
        Row: {
          amount_centavos: number
          business_id: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          mode: string
          payment_intent_id: string
          paymongo_payment_id: string | null
          sale_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_centavos: number
          business_id: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          mode: string
          payment_intent_id: string
          paymongo_payment_id?: string | null
          sale_id?: string | null
          status?: string
        }
        Update: {
          amount_centavos?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          mode?: string
          payment_intent_id?: string
          paymongo_payment_id?: string | null
          sale_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pos_qrph_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_qrph_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_qrph_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      price_history: {
        Row: {
          business_id: string
          changed_by: string | null
          created_at: string
          id: string
          new_price: number | null
          old_price: number | null
          product_id: string
          reason: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          changed_by?: string | null
          created_at?: string
          id?: string
          new_price?: number | null
          old_price?: number | null
          product_id: string
          reason?: string | null
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          changed_by?: string | null
          created_at?: string
          id?: string
          new_price?: number | null
          old_price?: number | null
          product_id?: string
          reason?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "price_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_history_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_history_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      price_lists: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          currency: string | null
          customer_id: string | null
          ends_on: string | null
          id: string
          min_quantity: number
          price: number
          product_id: string
          starts_on: string | null
          tier: string | null
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          customer_id?: string | null
          ends_on?: string | null
          id?: string
          min_quantity?: number
          price: number
          product_id: string
          starts_on?: string | null
          tier?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          customer_id?: string | null
          ends_on?: string | null
          id?: string
          min_quantity?: number
          price?: number
          product_id?: string
          starts_on?: string | null
          tier?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "price_lists_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      product_addon_groups: {
        Row: {
          business_id: string
          group_id: string
          id: string
          product_id: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          group_id: string
          id?: string
          product_id: string
          sort?: number
        }
        Update: {
          business_id?: string
          group_id?: string
          id?: string
          product_id?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_addon_groups_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_addon_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "addon_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_addon_groups_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          attributes: NonNullable<Json>
          barcode: string | null
          bin_location: string | null
          business_id: string
          cost_price: number
          created_at: string
          id: string
          last_purchase_cost: number | null
          last_purchase_date: string | null
          max_stock: number | null
          min_stock: number | null
          name: string
          product_id: string
          registered_cost: number | null
          reorder_level: number
          reorder_quantity: number | null
          selling_price: number
          sku: string | null
          status: string
          stock: number
          supplier_item_code: string | null
          updated_at: string
          weight: number | null
          wholesale_price: number | null
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          barcode?: string | null
          bin_location?: string | null
          business_id: string
          cost_price?: number
          created_at?: string
          id?: string
          last_purchase_cost?: number | null
          last_purchase_date?: string | null
          max_stock?: number | null
          min_stock?: number | null
          name: string
          product_id: string
          registered_cost?: number | null
          reorder_level?: number
          reorder_quantity?: number | null
          selling_price?: number
          sku?: string | null
          status?: string
          stock?: number
          supplier_item_code?: string | null
          updated_at?: string
          weight?: number | null
          wholesale_price?: number | null
        }
        Update: {
          attributes?: NonNullable<Json>
          barcode?: string | null
          bin_location?: string | null
          business_id?: string
          cost_price?: number
          created_at?: string
          id?: string
          last_purchase_cost?: number | null
          last_purchase_date?: string | null
          max_stock?: number | null
          min_stock?: number | null
          name?: string
          product_id?: string
          registered_cost?: number | null
          reorder_level?: number
          reorder_quantity?: number | null
          selling_price?: number
          sku?: string | null
          status?: string
          stock?: number
          supplier_item_code?: string | null
          updated_at?: string
          weight?: number | null
          wholesale_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      production_orders: {
        Row: {
          bom_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          end_date: string | null
          id: string
          labor_cost: number
          material_cost: number
          notes: string | null
          order_number: string | null
          overhead_cost: number
          produced_quantity: number
          product_id: string
          quantity: number
          start_date: string | null
          status: string
          total_cost: number
          updated_at: string
          warehouse_id: string | null
          waste_quantity: number
        }
        ComputedFields: never
        Insert: {
          bom_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          labor_cost?: number
          material_cost?: number
          notes?: string | null
          order_number?: string | null
          overhead_cost?: number
          produced_quantity?: number
          product_id: string
          quantity?: number
          start_date?: string | null
          status?: string
          total_cost?: number
          updated_at?: string
          warehouse_id?: string | null
          waste_quantity?: number
        }
        Update: {
          bom_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          labor_cost?: number
          material_cost?: number
          notes?: string | null
          order_number?: string | null
          overhead_cost?: number
          produced_quantity?: number
          product_id?: string
          quantity?: number
          start_date?: string | null
          status?: string
          total_cost?: number
          updated_at?: string
          warehouse_id?: string | null
          waste_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_orders_bom_id_fkey"
            columns: ["bom_id"]
            isOneToOne: false
            referencedRelation: "bill_of_materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          assigned_employee_id: string | null
          average_cost: number
          barcode: string | null
          batch_number: string | null
          billing_unit: string | null
          bin_location: string | null
          brand: string | null
          bundle_fixed_price: boolean
          business_id: string
          category_attributes: NonNullable<Json>
          category_id: string | null
          commission_rate: number | null
          consumption_mode: string
          cost_price: number
          costing_method: string | null
          created_at: string
          default_location_id: string | null
          default_tax_type: string
          description: string | null
          dimensions: NonNullable<Json>
          expiration_date: string | null
          has_bom: boolean
          has_variants: boolean
          id: string
          image_url: string | null
          image_urls: string[]
          income_account: string | null
          internal_ref: string | null
          inventory_model: string
          is_finished_good: boolean
          is_purchasable: boolean
          is_sellable: boolean
          item_subtype: string | null
          item_type: string
          labor_hours: number
          labor_rate: number
          last_purchase_cost: number | null
          last_purchase_date: string | null
          max_stock: number | null
          min_stock: number
          name: string
          negative_stock_mode: string
          output_quantity: number
          overhead_per_unit: number
          price_includes_tax: boolean
          product_type: string
          purchase_conversion: number
          purchase_unit: string | null
          registered_cost: number | null
          reorder_level: number
          reorder_quantity: number | null
          requires_booking: boolean
          reserved_stock: number
          selling_price: number
          serial_number: string | null
          service_duration_minutes: number | null
          sku: string | null
          standard_cost: number
          status: string
          stock: number
          subcategory_id: string | null
          supplier_id: string | null
          supplier_item_code: string | null
          tax_rate: number
          track_batch: boolean
          track_expiry: boolean
          track_serial: boolean
          track_stock: boolean
          track_warranty: boolean
          unit: string
          updated_at: string
          variant_options: NonNullable<Json>
          warranty_months: number | null
          weight: number | null
          wholesale_price: number | null
        }
        ComputedFields: never
        Insert: {
          assigned_employee_id?: string | null
          average_cost?: number
          barcode?: string | null
          batch_number?: string | null
          billing_unit?: string | null
          bin_location?: string | null
          brand?: string | null
          bundle_fixed_price?: boolean
          business_id: string
          category_attributes?: NonNullable<Json>
          category_id?: string | null
          commission_rate?: number | null
          consumption_mode?: string
          cost_price?: number
          costing_method?: string | null
          created_at?: string
          default_location_id?: string | null
          default_tax_type?: string
          description?: string | null
          dimensions?: NonNullable<Json>
          expiration_date?: string | null
          has_bom?: boolean
          has_variants?: boolean
          id?: string
          image_url?: string | null
          image_urls?: string[]
          income_account?: string | null
          internal_ref?: string | null
          inventory_model?: string
          is_finished_good?: boolean
          is_purchasable?: boolean
          is_sellable?: boolean
          item_subtype?: string | null
          item_type?: string
          labor_hours?: number
          labor_rate?: number
          last_purchase_cost?: number | null
          last_purchase_date?: string | null
          max_stock?: number | null
          min_stock?: number
          name: string
          negative_stock_mode?: string
          output_quantity?: number
          overhead_per_unit?: number
          price_includes_tax?: boolean
          product_type?: string
          purchase_conversion?: number
          purchase_unit?: string | null
          registered_cost?: number | null
          reorder_level?: number
          reorder_quantity?: number | null
          requires_booking?: boolean
          reserved_stock?: number
          selling_price?: number
          serial_number?: string | null
          service_duration_minutes?: number | null
          sku?: string | null
          standard_cost?: number
          status?: string
          stock?: number
          subcategory_id?: string | null
          supplier_id?: string | null
          supplier_item_code?: string | null
          tax_rate?: number
          track_batch?: boolean
          track_expiry?: boolean
          track_serial?: boolean
          track_stock?: boolean
          track_warranty?: boolean
          unit?: string
          updated_at?: string
          variant_options?: NonNullable<Json>
          warranty_months?: number | null
          weight?: number | null
          wholesale_price?: number | null
        }
        Update: {
          assigned_employee_id?: string | null
          average_cost?: number
          barcode?: string | null
          batch_number?: string | null
          billing_unit?: string | null
          bin_location?: string | null
          brand?: string | null
          bundle_fixed_price?: boolean
          business_id?: string
          category_attributes?: NonNullable<Json>
          category_id?: string | null
          commission_rate?: number | null
          consumption_mode?: string
          cost_price?: number
          costing_method?: string | null
          created_at?: string
          default_location_id?: string | null
          default_tax_type?: string
          description?: string | null
          dimensions?: NonNullable<Json>
          expiration_date?: string | null
          has_bom?: boolean
          has_variants?: boolean
          id?: string
          image_url?: string | null
          image_urls?: string[]
          income_account?: string | null
          internal_ref?: string | null
          inventory_model?: string
          is_finished_good?: boolean
          is_purchasable?: boolean
          is_sellable?: boolean
          item_subtype?: string | null
          item_type?: string
          labor_hours?: number
          labor_rate?: number
          last_purchase_cost?: number | null
          last_purchase_date?: string | null
          max_stock?: number | null
          min_stock?: number
          name?: string
          negative_stock_mode?: string
          output_quantity?: number
          overhead_per_unit?: number
          price_includes_tax?: boolean
          product_type?: string
          purchase_conversion?: number
          purchase_unit?: string | null
          registered_cost?: number | null
          reorder_level?: number
          reorder_quantity?: number | null
          requires_booking?: boolean
          reserved_stock?: number
          selling_price?: number
          serial_number?: string | null
          service_duration_minutes?: number | null
          sku?: string | null
          standard_cost?: number
          status?: string
          stock?: number
          subcategory_id?: string | null
          supplier_id?: string | null
          supplier_item_code?: string | null
          tax_rate?: number
          track_batch?: boolean
          track_expiry?: boolean
          track_serial?: boolean
          track_stock?: boolean
          track_warranty?: boolean
          unit?: string
          updated_at?: string
          variant_options?: NonNullable<Json>
          warranty_months?: number | null
          weight?: number | null
          wholesale_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "products_assigned_employee_id_fkey"
            columns: ["assigned_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_default_location_id_fkey"
            columns: ["default_location_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_subcategory_id_fkey"
            columns: ["subcategory_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      promo_code_redemptions: {
        Row: {
          business_id: string
          code: string
          created_at: string
          discount_amount: number
          final_amount: number
          id: string
          original_amount: number
          plan_id: string | null
          promo_code_id: string
          redeemed_by: string | null
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code: string
          created_at?: string
          discount_amount: number
          final_amount: number
          id?: string
          original_amount: number
          plan_id?: string | null
          promo_code_id: string
          redeemed_by?: string | null
          subscription_id?: string | null
        }
        Update: {
          business_id?: string
          code?: string
          created_at?: string
          discount_amount?: number
          final_amount?: number
          id?: string
          original_amount?: number
          plan_id?: string | null
          promo_code_id?: string
          redeemed_by?: string | null
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "promo_code_redemptions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_code_redemptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_code_redemptions_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_code_redemptions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_codes: {
        Row: {
          active: boolean
          affiliate_partner_id: string | null
          applicable_plans: string[]
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          discount_type: string
          discount_value: number
          duration: string
          ends_at: string | null
          id: string
          max_per_business: number
          max_redemptions: number | null
          min_amount: number | null
          redemption_count: number
          starts_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          affiliate_partner_id?: string | null
          applicable_plans?: string[]
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_type: string
          discount_value: number
          duration?: string
          ends_at?: string | null
          id?: string
          max_per_business?: number
          max_redemptions?: number | null
          min_amount?: number | null
          redemption_count?: number
          starts_at?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          affiliate_partner_id?: string | null
          applicable_plans?: string[]
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_type?: string
          discount_value?: number
          duration?: string
          ends_at?: string | null
          id?: string
          max_per_business?: number
          max_redemptions?: number | null
          min_amount?: number | null
          redemption_count?: number
          starts_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_codes_affiliate_partner_id_fkey"
            columns: ["affiliate_partner_id"]
            isOneToOne: false
            referencedRelation: "affiliate_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_items: {
        Row: {
          business_id: string
          created_at: string
          damaged_quantity: number
          discount: number
          entered_quantity: number | null
          entered_unit: string | null
          expected_date: string | null
          id: string
          notes: string | null
          product_id: string | null
          purchase_order_id: string
          quantity: number
          received_quantity: number
          rejected_quantity: number
          supplier_sku: string | null
          tax: number
          total: number
          unit: string | null
          unit_cost: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          damaged_quantity?: number
          discount?: number
          entered_quantity?: number | null
          entered_unit?: string | null
          expected_date?: string | null
          id?: string
          notes?: string | null
          product_id?: string | null
          purchase_order_id: string
          quantity?: number
          received_quantity?: number
          rejected_quantity?: number
          supplier_sku?: string | null
          tax?: number
          total?: number
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          damaged_quantity?: number
          discount?: number
          entered_quantity?: number | null
          entered_unit?: string | null
          expected_date?: string | null
          id?: string
          notes?: string | null
          product_id?: string | null
          purchase_order_id?: string
          quantity?: number
          received_quantity?: number
          rejected_quantity?: number
          supplier_sku?: string | null
          tax?: number
          total?: number
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          business_id: string
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          closed_at: string | null
          created_at: string
          created_by: string | null
          currency: string | null
          discount: number
          exchange_rate: number
          expected_date: string | null
          id: string
          landed_cost_method: string
          notes: string | null
          order_date: string
          other_charges: number
          paid: number
          payment_terms: string | null
          po_number: string
          request_id: string | null
          sent_at: string | null
          shipping_cost: number
          status: string
          subtotal: number
          supplier_id: string | null
          tax: number
          total: number
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          business_id: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          discount?: number
          exchange_rate?: number
          expected_date?: string | null
          id?: string
          landed_cost_method?: string
          notes?: string | null
          order_date?: string
          other_charges?: number
          paid?: number
          payment_terms?: string | null
          po_number: string
          request_id?: string | null
          sent_at?: string | null
          shipping_cost?: number
          status?: string
          subtotal?: number
          supplier_id?: string | null
          tax?: number
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          business_id?: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          discount?: number
          exchange_rate?: number
          expected_date?: string | null
          id?: string
          landed_cost_method?: string
          notes?: string | null
          order_date?: string
          other_charges?: number
          paid?: number
          payment_terms?: string | null
          po_number?: string
          request_id?: string | null
          sent_at?: string | null
          shipping_cost?: number
          status?: string
          subtotal?: number
          supplier_id?: string | null
          tax?: number
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "purchase_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_request_items: {
        Row: {
          business_id: string
          created_at: string
          estimated_cost: number
          id: string
          notes: string | null
          product_id: string | null
          quantity: number
          request_id: string
          unit: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          estimated_cost?: number
          id?: string
          notes?: string | null
          product_id?: string | null
          quantity?: number
          request_id: string
          unit?: string | null
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          estimated_cost?: number
          id?: string
          notes?: string | null
          product_id?: string | null
          quantity?: number
          request_id?: string
          unit?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_request_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_request_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_request_items_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "purchase_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_request_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_requests: {
        Row: {
          business_id: string
          converted_po_id: string | null
          created_at: string
          created_by: string | null
          department: string | null
          id: string
          notes: string | null
          reason: string | null
          request_date: string
          request_number: string
          requester_id: string | null
          requester_name: string | null
          required_date: string | null
          status: string
          supplier_id: string | null
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          converted_po_id?: string | null
          created_at?: string
          created_by?: string | null
          department?: string | null
          id?: string
          notes?: string | null
          reason?: string | null
          request_date?: string
          request_number: string
          requester_id?: string | null
          requester_name?: string | null
          required_date?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          converted_po_id?: string | null
          created_at?: string
          created_by?: string | null
          department?: string | null
          id?: string
          notes?: string | null
          reason?: string | null
          request_date?: string
          request_number?: string
          requester_id?: string | null
          requester_name?: string | null
          required_date?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_requests_converted_po_id_fkey"
            columns: ["converted_po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_requests_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_requests_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_return_items: {
        Row: {
          batch_id: string | null
          business_id: string
          created_at: string
          id: string
          product_id: string
          quantity: number
          reason: string | null
          return_id: string
          serial_ids: string[] | null
          total: number
          unit_cost: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          business_id: string
          created_at?: string
          id?: string
          product_id: string
          quantity?: number
          reason?: string | null
          return_id: string
          serial_ids?: string[] | null
          total?: number
          unit_cost?: number
          variant_id?: string | null
        }
        Update: {
          batch_id?: string | null
          business_id?: string
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          reason?: string | null
          return_id?: string
          serial_ids?: string[] | null
          total?: number
          unit_cost?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_return_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_return_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_return_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "purchase_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_return_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_returns: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          goods_receipt_id: string | null
          id: string
          purchase_order_id: string | null
          reason: string | null
          return_date: string
          return_number: string
          status: string
          supplier_id: string | null
          total: number
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          goods_receipt_id?: string | null
          id?: string
          purchase_order_id?: string | null
          reason?: string | null
          return_date?: string
          return_number: string
          status?: string
          supplier_id?: string | null
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          goods_receipt_id?: string | null
          id?: string
          purchase_order_id?: string | null
          reason?: string | null
          return_date?: string
          return_number?: string
          status?: string
          supplier_id?: string | null
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_returns_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_goods_receipt_id_fkey"
            columns: ["goods_receipt_id"]
            isOneToOne: false
            referencedRelation: "goods_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      qrph_payments: {
        Row: {
          amount_centavos: number
          business_id: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          invoice_id: string
          mode: string
          paid_at: string | null
          payment_intent_id: string
          paymongo_payment_id: string | null
          qr_image: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_centavos: number
          business_id: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          invoice_id: string
          mode?: string
          paid_at?: string | null
          payment_intent_id: string
          paymongo_payment_id?: string | null
          qr_image: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount_centavos?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          invoice_id?: string
          mode?: string
          paid_at?: string | null
          payment_intent_id?: string
          paymongo_payment_id?: string | null
          qr_image?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "qrph_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qrph_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      register_movements: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          reference: string | null
          register_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          reference?: string | null
          register_id: string
          type: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          reference?: string | null
          register_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "register_movements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "register_movements_register_id_fkey"
            columns: ["register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_item_addons: {
        Row: {
          business_id: string
          created_at: string
          extra_cost: number
          extra_price: number
          group_name: string
          id: string
          option_id: string | null
          option_name: string
          sale_item_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          extra_cost?: number
          extra_price?: number
          group_name: string
          id?: string
          option_id?: string | null
          option_name: string
          sale_item_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          extra_cost?: number
          extra_price?: number
          group_name?: string
          id?: string
          option_id?: string | null
          option_name?: string
          sale_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_item_addons_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_item_addons_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "addon_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_item_addons_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_item_addons_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sales_document_items"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_items: {
        Row: {
          batch_id: string | null
          business_id: string
          condition: string | null
          created_at: string
          description: string | null
          discount: number
          discount_type: string
          fulfilled_quantity: number
          id: string
          line_cogs: number | null
          line_total: number
          notes: string | null
          product_id: string | null
          product_name: string | null
          quantity: number
          returned_quantity: number
          sale_id: string
          serial_ids: string[] | null
          sku: string | null
          tax: number
          tax_rate: number
          tax_type: string | null
          total: number
          unit: string | null
          unit_cost: number
          unit_price: number
          variant_id: string | null
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          business_id: string
          condition?: string | null
          created_at?: string
          description?: string | null
          discount?: number
          discount_type?: string
          fulfilled_quantity?: number
          id?: string
          line_cogs?: number | null
          line_total?: number
          notes?: string | null
          product_id?: string | null
          product_name?: string | null
          quantity?: number
          returned_quantity?: number
          sale_id: string
          serial_ids?: string[] | null
          sku?: string | null
          tax?: number
          tax_rate?: number
          tax_type?: string | null
          total?: number
          unit?: string | null
          unit_cost?: number
          unit_price?: number
          variant_id?: string | null
          variant_label?: string | null
        }
        Update: {
          batch_id?: string | null
          business_id?: string
          condition?: string | null
          created_at?: string
          description?: string | null
          discount?: number
          discount_type?: string
          fulfilled_quantity?: number
          id?: string
          line_cogs?: number | null
          line_total?: number
          notes?: string | null
          product_id?: string | null
          product_name?: string | null
          quantity?: number
          returned_quantity?: number
          sale_id?: string
          serial_ids?: string[] | null
          sku?: string | null
          tax?: number
          tax_rate?: number
          tax_type?: string | null
          total?: number
          unit?: string | null
          unit_cost?: number
          unit_price?: number
          variant_id?: string | null
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_payments: {
        Row: {
          amount: number
          amount_applied: number
          business_id: string
          change_given: number
          created_at: string
          created_by: string | null
          ewt_certificate_no: string | null
          ewt_withheld_amount: number
          id: string
          is_refund: boolean
          method: string
          notes: string | null
          paid_at: string
          payment_reference_no: string | null
          reference: string | null
          register_id: string | null
          sale_id: string
          tendered: number | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          amount_applied?: number
          business_id: string
          change_given?: number
          created_at?: string
          created_by?: string | null
          ewt_certificate_no?: string | null
          ewt_withheld_amount?: number
          id?: string
          is_refund?: boolean
          method?: string
          notes?: string | null
          paid_at?: string
          payment_reference_no?: string | null
          reference?: string | null
          register_id?: string | null
          sale_id: string
          tendered?: number | null
        }
        Update: {
          amount?: number
          amount_applied?: number
          business_id?: string
          change_given?: number
          created_at?: string
          created_by?: string | null
          ewt_certificate_no?: string | null
          ewt_withheld_amount?: number
          id?: string
          is_refund?: boolean
          method?: string
          notes?: string | null
          paid_at?: string
          payment_reference_no?: string | null
          reference?: string | null
          register_id?: string | null
          sale_id?: string
          tendered?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_register_id_fkey"
            columns: ["register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          amount_paid: number
          balance_due: number
          base_total: number | null
          billing_address: string | null
          business_id: string
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          channel: string
          client_tx_id: string | null
          cost_total: number
          created_at: string
          created_by: string | null
          currency: string | null
          customer_address: string | null
          customer_business_style: string | null
          customer_id: string | null
          customer_name_snapshot: string | null
          customer_registered_name: string | null
          customer_status: string
          customer_tin: string | null
          customer_tin_snapshot: string | null
          delivery_status: string | null
          discount: number
          discount_type: string
          discount_value: number
          document_number: string | null
          document_series_id: string | null
          document_status: string
          document_type: string
          due_date: string | null
          ewt_amount: number
          ewt_rate: number
          exchange_rate: number
          expected_date: string | null
          expires_on: string | null
          finalized_at: string | null
          fulfillment_status: string
          grand_total_after: number | null
          grand_total_before: number | null
          id: string
          inventory_posted: boolean
          issue_date: string
          location_id: string | null
          non_vat_amount: number
          notes: string | null
          original_sale_id: string | null
          other_charges: number
          paid: number
          payment_method: string
          payment_status: string
          payment_terms: string | null
          posted_at: string | null
          print_snapshot: Json | null
          quote_id: string | null
          register_id: string | null
          reprint_count: number
          return_reason: string | null
          sale_date: string
          sale_number: string
          sale_type: string
          sales_order_id: string | null
          salesperson_id: string | null
          shipping: number
          shipping_address: string | null
          shipping_method: string | null
          source: string | null
          status: string
          statutory_buyer_id: string | null
          statutory_buyer_name: string | null
          statutory_buyer_tin: string | null
          statutory_discount_amount: number
          statutory_discount_type: string | null
          statutory_eligibility_confirmed: boolean
          subtotal: number
          tax: number
          tax_inclusive: boolean
          total: number
          total_amount: number
          tracking_number: string | null
          updated_at: string
          vat_amount: number
          vat_exempt_amount: number
          vat_exempt_sales: number
          vatable_amount: number
          vatable_sales: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          zero_rated_amount: number
          zero_rated_sales: number
        }
        ComputedFields: never
        Insert: {
          amount_paid?: number
          balance_due?: number
          base_total?: number | null
          billing_address?: string | null
          business_id: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          channel?: string
          client_tx_id?: string | null
          cost_total?: number
          created_at?: string
          created_by?: string | null
          currency?: string | null
          customer_address?: string | null
          customer_business_style?: string | null
          customer_id?: string | null
          customer_name_snapshot?: string | null
          customer_registered_name?: string | null
          customer_status?: string
          customer_tin?: string | null
          customer_tin_snapshot?: string | null
          delivery_status?: string | null
          discount?: number
          discount_type?: string
          discount_value?: number
          document_number?: string | null
          document_series_id?: string | null
          document_status?: string
          document_type?: string
          due_date?: string | null
          ewt_amount?: number
          ewt_rate?: number
          exchange_rate?: number
          expected_date?: string | null
          expires_on?: string | null
          finalized_at?: string | null
          fulfillment_status?: string
          grand_total_after?: number | null
          grand_total_before?: number | null
          id?: string
          inventory_posted?: boolean
          issue_date?: string
          location_id?: string | null
          non_vat_amount?: number
          notes?: string | null
          original_sale_id?: string | null
          other_charges?: number
          paid?: number
          payment_method?: string
          payment_status?: string
          payment_terms?: string | null
          posted_at?: string | null
          print_snapshot?: Json | null
          quote_id?: string | null
          register_id?: string | null
          reprint_count?: number
          return_reason?: string | null
          sale_date?: string
          sale_number: string
          sale_type?: string
          sales_order_id?: string | null
          salesperson_id?: string | null
          shipping?: number
          shipping_address?: string | null
          shipping_method?: string | null
          source?: string | null
          status?: string
          statutory_buyer_id?: string | null
          statutory_buyer_name?: string | null
          statutory_buyer_tin?: string | null
          statutory_discount_amount?: number
          statutory_discount_type?: string | null
          statutory_eligibility_confirmed?: boolean
          subtotal?: number
          tax?: number
          tax_inclusive?: boolean
          total?: number
          total_amount?: number
          tracking_number?: string | null
          updated_at?: string
          vat_amount?: number
          vat_exempt_amount?: number
          vat_exempt_sales?: number
          vatable_amount?: number
          vatable_sales?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          zero_rated_amount?: number
          zero_rated_sales?: number
        }
        Update: {
          amount_paid?: number
          balance_due?: number
          base_total?: number | null
          billing_address?: string | null
          business_id?: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          channel?: string
          client_tx_id?: string | null
          cost_total?: number
          created_at?: string
          created_by?: string | null
          currency?: string | null
          customer_address?: string | null
          customer_business_style?: string | null
          customer_id?: string | null
          customer_name_snapshot?: string | null
          customer_registered_name?: string | null
          customer_status?: string
          customer_tin?: string | null
          customer_tin_snapshot?: string | null
          delivery_status?: string | null
          discount?: number
          discount_type?: string
          discount_value?: number
          document_number?: string | null
          document_series_id?: string | null
          document_status?: string
          document_type?: string
          due_date?: string | null
          ewt_amount?: number
          ewt_rate?: number
          exchange_rate?: number
          expected_date?: string | null
          expires_on?: string | null
          finalized_at?: string | null
          fulfillment_status?: string
          grand_total_after?: number | null
          grand_total_before?: number | null
          id?: string
          inventory_posted?: boolean
          issue_date?: string
          location_id?: string | null
          non_vat_amount?: number
          notes?: string | null
          original_sale_id?: string | null
          other_charges?: number
          paid?: number
          payment_method?: string
          payment_status?: string
          payment_terms?: string | null
          posted_at?: string | null
          print_snapshot?: Json | null
          quote_id?: string | null
          register_id?: string | null
          reprint_count?: number
          return_reason?: string | null
          sale_date?: string
          sale_number?: string
          sale_type?: string
          sales_order_id?: string | null
          salesperson_id?: string | null
          shipping?: number
          shipping_address?: string | null
          shipping_method?: string | null
          source?: string | null
          status?: string
          statutory_buyer_id?: string | null
          statutory_buyer_name?: string | null
          statutory_buyer_tin?: string | null
          statutory_discount_amount?: number
          statutory_discount_type?: string | null
          statutory_eligibility_confirmed?: boolean
          subtotal?: number
          tax?: number
          tax_inclusive?: boolean
          total?: number
          total_amount?: number
          tracking_number?: string | null
          updated_at?: string
          vat_amount?: number
          vat_exempt_amount?: number
          vat_exempt_sales?: number
          vatable_amount?: number
          vatable_sales?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          zero_rated_amount?: number
          zero_rated_sales?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_document_series_id_fkey"
            columns: ["document_series_id"]
            isOneToOne: false
            referencedRelation: "document_series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_original_sale_id_fkey"
            columns: ["original_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_original_sale_id_fkey"
            columns: ["original_sale_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      serial_numbers: {
        Row: {
          business_id: string
          created_at: string
          id: string
          notes: string | null
          product_id: string
          purchase_date: string | null
          serial_number: string
          status: string
          supplier_id: string | null
          updated_at: string
          variant_id: string | null
          warehouse_id: string | null
          warranty_expiry: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          notes?: string | null
          product_id: string
          purchase_date?: string | null
          serial_number: string
          status?: string
          supplier_id?: string | null
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
          warranty_expiry?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          product_id?: string
          purchase_date?: string | null
          serial_number?: string
          status?: string
          supplier_id?: string | null
          updated_at?: string
          variant_id?: string | null
          warehouse_id?: string | null
          warranty_expiry?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "serial_numbers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "serial_numbers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "serial_numbers_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "serial_numbers_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "serial_numbers_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      shadow_evaluations: {
        Row: {
          blocked_reason: string | null
          business_id: string
          country_code: string | null
          created_at: string
          cycle_key: string
          deltas_minor: NonNullable<Json>
          duration_ms: number
          employment_id: string | null
          id: string
          legal_entity_id: string | null
          mismatch_count: number
          mismatched_fields: string[]
          outcome: string
          period_end: string
          period_start: string | null
          ruleset_id: string | null
          ruleset_version: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_reason?: string | null
          business_id: string
          country_code?: string | null
          created_at?: string
          cycle_key: string
          deltas_minor?: NonNullable<Json>
          duration_ms?: number
          employment_id?: string | null
          id?: string
          legal_entity_id?: string | null
          mismatch_count?: number
          mismatched_fields?: string[]
          outcome: string
          period_end: string
          period_start?: string | null
          ruleset_id?: string | null
          ruleset_version?: string | null
        }
        Update: {
          blocked_reason?: string | null
          business_id?: string
          country_code?: string | null
          created_at?: string
          cycle_key?: string
          deltas_minor?: NonNullable<Json>
          duration_ms?: number
          employment_id?: string | null
          id?: string
          legal_entity_id?: string | null
          mismatch_count?: number
          mismatched_fields?: string[]
          outcome?: string
          period_end?: string
          period_start?: string | null
          ruleset_id?: string | null
          ruleset_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shadow_evaluations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_evaluations_employment_id_fkey"
            columns: ["employment_id"]
            isOneToOne: false
            referencedRelation: "employments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_evaluations_legal_entity_id_fkey"
            columns: ["legal_entity_id"]
            isOneToOne: false
            referencedRelation: "legal_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shadow_evaluations_ruleset_id_fkey"
            columns: ["ruleset_id"]
            isOneToOne: false
            referencedRelation: "statutory_rulesets"
            referencedColumns: ["id"]
          },
        ]
      }
      statutory_rulesets: {
        Row: {
          activated_at: string | null
          activated_by: string | null
          business_id: string | null
          code: string
          country_code: string
          created_at: string
          created_by: string | null
          data_json: NonNullable<Json>
          effective_from: string
          effective_to: string | null
          id: string
          is_active: boolean | null
          legal_entity_id: string | null
          retired_at: string | null
          retired_by: string | null
          status: string
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          activated_by?: string | null
          business_id?: string | null
          code: string
          country_code: string
          created_at?: string
          created_by?: string | null
          data_json: NonNullable<Json>
          effective_from: string
          effective_to?: string | null
          id?: string
          is_active?: never
          legal_entity_id?: string | null
          retired_at?: string | null
          retired_by?: string | null
          status?: string
          updated_at?: string
          version: string
        }
        Update: {
          activated_at?: string | null
          activated_by?: string | null
          business_id?: string | null
          code?: string
          country_code?: string
          created_at?: string
          created_by?: string | null
          data_json?: NonNullable<Json>
          effective_from?: string
          effective_to?: string | null
          id?: string
          is_active?: never
          legal_entity_id?: string | null
          retired_at?: string | null
          retired_by?: string | null
          status?: string
          updated_at?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "statutory_rulesets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statutory_rulesets_legal_entity_id_fkey"
            columns: ["legal_entity_id"]
            isOneToOne: false
            referencedRelation: "legal_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_count_items: {
        Row: {
          business_id: string
          counted_quantity: number | null
          created_at: string
          entered_counted_quantity: number | null
          entered_unit: string | null
          expected_quantity: number
          id: string
          product_id: string
          stock_count_id: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          counted_quantity?: number | null
          created_at?: string
          entered_counted_quantity?: number | null
          entered_unit?: string | null
          expected_quantity?: number
          id?: string
          product_id: string
          stock_count_id: string
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          counted_quantity?: number | null
          created_at?: string
          entered_counted_quantity?: number | null
          entered_unit?: string | null
          expected_quantity?: number
          id?: string
          product_id?: string
          stock_count_id?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_items_stock_count_id_fkey"
            columns: ["stock_count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          business_id: string
          confirmed_at: string | null
          counted_by: string | null
          created_at: string
          id: string
          notes: string | null
          reference: string | null
          status: string
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          confirmed_at?: string | null
          counted_by?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          reference?: string | null
          status?: string
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          confirmed_at?: string | null
          counted_by?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          reference?: string | null
          status?: string
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_counts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_counts_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfer_items: {
        Row: {
          batch_id: string | null
          created_at: string
          dest_product_id: string | null
          discrepancy_reason: string | null
          entered_quantity: number | null
          entered_unit: string | null
          id: string
          product_barcode: string | null
          product_id: string
          product_name: string | null
          product_sku: string | null
          quantity: number
          received_quantity: number | null
          transfer_id: string
          unit: string | null
          unit_cost: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          created_at?: string
          dest_product_id?: string | null
          discrepancy_reason?: string | null
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          product_barcode?: string | null
          product_id: string
          product_name?: string | null
          product_sku?: string | null
          quantity: number
          received_quantity?: number | null
          transfer_id: string
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
        }
        Update: {
          batch_id?: string | null
          created_at?: string
          dest_product_id?: string | null
          discrepancy_reason?: string | null
          entered_quantity?: number | null
          entered_unit?: string | null
          id?: string
          product_barcode?: string | null
          product_id?: string
          product_name?: string | null
          product_sku?: string | null
          quantity?: number
          received_quantity?: number | null
          transfer_id?: string
          unit?: string | null
          unit_cost?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfer_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_dest_product_id_fkey"
            columns: ["dest_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "stock_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfers: {
        Row: {
          created_at: string
          created_by: string | null
          dest_business_id: string
          dest_business_name: string | null
          dest_warehouse_id: string | null
          dest_warehouse_name: string | null
          id: string
          is_cross_business: boolean
          notes: string | null
          receipt_reference: string | null
          received_at: string | null
          received_by: string | null
          reference: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          source_business_id: string
          source_business_name: string | null
          source_warehouse_id: string | null
          source_warehouse_name: string | null
          status: string
          total_value: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          dest_business_id: string
          dest_business_name?: string | null
          dest_warehouse_id?: string | null
          dest_warehouse_name?: string | null
          id?: string
          is_cross_business?: boolean
          notes?: string | null
          receipt_reference?: string | null
          received_at?: string | null
          received_by?: string | null
          reference: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          source_business_id: string
          source_business_name?: string | null
          source_warehouse_id?: string | null
          source_warehouse_name?: string | null
          status?: string
          total_value?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          dest_business_id?: string
          dest_business_name?: string | null
          dest_warehouse_id?: string | null
          dest_warehouse_name?: string | null
          id?: string
          is_cross_business?: boolean
          notes?: string | null
          receipt_reference?: string | null
          received_at?: string | null
          received_by?: string | null
          reference?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          source_business_id?: string
          source_business_name?: string | null
          source_warehouse_id?: string | null
          source_warehouse_name?: string | null
          status?: string
          total_value?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfers_dest_business_id_fkey"
            columns: ["dest_business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_dest_warehouse_id_fkey"
            columns: ["dest_warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_source_business_id_fkey"
            columns: ["source_business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_source_warehouse_id_fkey"
            columns: ["source_warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_discounts: {
        Row: {
          active: boolean
          business_id: string
          code: string
          created_at: string
          discount_amount: number
          discount_type: string
          discount_value: number
          duration: string
          ends_at: string | null
          final_amount: number
          fulfilment_status: string
          id: string
          original_amount: number
          promo_code_id: string | null
          provider_applied: boolean
          remaining_cycles: number | null
          starts_at: string
          subscription_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          code: string
          created_at?: string
          discount_amount: number
          discount_type: string
          discount_value: number
          duration?: string
          ends_at?: string | null
          final_amount: number
          fulfilment_status?: string
          id?: string
          original_amount: number
          promo_code_id?: string | null
          provider_applied?: boolean
          remaining_cycles?: number | null
          starts_at?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          business_id?: string
          code?: string
          created_at?: string
          discount_amount?: number
          discount_type?: string
          discount_value?: number
          duration?: string
          ends_at?: string | null
          final_amount?: number
          fulfilment_status?: string
          id?: string
          original_amount?: number
          promo_code_id?: string | null
          provider_applied?: boolean
          remaining_cycles?: number | null
          starts_at?: string
          subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_discounts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_discounts_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_discounts_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_events: {
        Row: {
          business_id: string | null
          created_at: string
          error: string | null
          event_type: string
          external_event_id: string | null
          id: string
          livemode: boolean | null
          payload: Json | null
          processed_at: string | null
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          created_at?: string
          error?: string | null
          event_type: string
          external_event_id?: string | null
          id?: string
          livemode?: boolean | null
          payload?: Json | null
          processed_at?: string | null
          subscription_id?: string | null
        }
        Update: {
          business_id?: string | null
          created_at?: string
          error?: string | null
          event_type?: string
          external_event_id?: string | null
          id?: string
          livemode?: boolean | null
          payload?: Json | null
          processed_at?: string | null
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_events_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_payments: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          currency: string
          description: string | null
          failure_reason: string | null
          id: string
          invoice_id: string | null
          method_brand: string | null
          method_last4: string | null
          paid_at: string | null
          payment_intent_id: string | null
          paymongo_payment_id: string | null
          refunded_amount: number
          status: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          created_at?: string
          currency?: string
          description?: string | null
          failure_reason?: string | null
          id?: string
          invoice_id?: string | null
          method_brand?: string | null
          method_last4?: string | null
          paid_at?: string | null
          payment_intent_id?: string | null
          paymongo_payment_id?: string | null
          refunded_amount?: number
          status?: string
          subscription_id?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          currency?: string
          description?: string | null
          failure_reason?: string | null
          id?: string
          invoice_id?: string | null
          method_brand?: string | null
          method_last4?: string | null
          paid_at?: string | null
          payment_intent_id?: string | null
          paymongo_payment_id?: string | null
          refunded_amount?: number
          status?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "billing_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_payments_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          billing_interval: string
          created_at: string
          currency: string
          description: string | null
          id: string
          name: string
          paymongo_plan_id: string | null
          paymongo_synced_at: string | null
          paymongo_synced_price: number | null
          paymongo_test_plan_id: string | null
          paymongo_test_synced_price: number | null
          price: number
          slug: string
          sort_order: number
          status: string
          trial_days: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_interval?: string
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          name: string
          paymongo_plan_id?: string | null
          paymongo_synced_at?: string | null
          paymongo_synced_price?: number | null
          paymongo_test_plan_id?: string | null
          paymongo_test_synced_price?: number | null
          price?: number
          slug: string
          sort_order?: number
          status?: string
          trial_days?: number
          updated_at?: string
        }
        Update: {
          billing_interval?: string
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          name?: string
          paymongo_plan_id?: string | null
          paymongo_synced_at?: string | null
          paymongo_synced_price?: number | null
          paymongo_test_plan_id?: string | null
          paymongo_test_synced_price?: number | null
          price?: number
          slug?: string
          sort_order?: number
          status?: string
          trial_days?: number
          updated_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          activated_at: string | null
          business_id: string
          cancel_at_period_end: boolean
          cancelled_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          ended_at: string | null
          id: string
          last_synced_at: string | null
          latest_invoice_id: string | null
          latest_payment_intent_id: string | null
          payment_method_brand: string | null
          payment_method_last4: string | null
          payment_method_type: string | null
          paymongo_customer_id: string | null
          paymongo_plan_id: string | null
          paymongo_subscription_id: string | null
          pending_plan_effective_at: string | null
          pending_plan_id: string | null
          plan_id: string
          start_date: string
          status: string
          test_mode: boolean
          trial_ends_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          business_id: string
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          ended_at?: string | null
          id?: string
          last_synced_at?: string | null
          latest_invoice_id?: string | null
          latest_payment_intent_id?: string | null
          payment_method_brand?: string | null
          payment_method_last4?: string | null
          payment_method_type?: string | null
          paymongo_customer_id?: string | null
          paymongo_plan_id?: string | null
          paymongo_subscription_id?: string | null
          pending_plan_effective_at?: string | null
          pending_plan_id?: string | null
          plan_id: string
          start_date?: string
          status?: string
          test_mode?: boolean
          trial_ends_at?: string | null
          updated_at?: string
        }
        Update: {
          activated_at?: string | null
          business_id?: string
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          ended_at?: string | null
          id?: string
          last_synced_at?: string | null
          latest_invoice_id?: string | null
          latest_payment_intent_id?: string | null
          payment_method_brand?: string | null
          payment_method_last4?: string | null
          payment_method_type?: string | null
          paymongo_customer_id?: string | null
          paymongo_plan_id?: string | null
          paymongo_subscription_id?: string | null
          pending_plan_effective_at?: string | null
          pending_plan_id?: string | null
          plan_id?: string
          start_date?: string
          status?: string
          test_mode?: boolean
          trial_ends_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_pending_plan_id_fkey"
            columns: ["pending_plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_credits: {
        Row: {
          amount: number
          applied: number
          business_id: string
          created_at: string
          currency: string | null
          id: string
          notes: string | null
          purchase_return_id: string | null
          status: string
          supplier_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          applied?: number
          business_id: string
          created_at?: string
          currency?: string | null
          id?: string
          notes?: string | null
          purchase_return_id?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          applied?: number
          business_id?: string
          created_at?: string
          currency?: string | null
          id?: string
          notes?: string | null
          purchase_return_id?: string | null
          status?: string
          supplier_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_credits_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_credits_purchase_return_id_fkey"
            columns: ["purchase_return_id"]
            isOneToOne: false
            referencedRelation: "purchase_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_credits_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_invoices: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          currency: string | null
          due_date: string | null
          exchange_rate: number
          goods_receipt_id: string | null
          id: string
          invoice_date: string
          invoice_number: string
          invoiced_quantity: number
          match_notes: string | null
          match_status: string
          notes: string | null
          purchase_order_id: string | null
          status: string
          subtotal: number
          supplier_id: string | null
          tax: number
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          due_date?: string | null
          exchange_rate?: number
          goods_receipt_id?: string | null
          id?: string
          invoice_date?: string
          invoice_number: string
          invoiced_quantity?: number
          match_notes?: string | null
          match_status?: string
          notes?: string | null
          purchase_order_id?: string | null
          status?: string
          subtotal?: number
          supplier_id?: string | null
          tax?: number
          total?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          due_date?: string | null
          exchange_rate?: number
          goods_receipt_id?: string | null
          id?: string
          invoice_date?: string
          invoice_number?: string
          invoiced_quantity?: number
          match_notes?: string | null
          match_status?: string
          notes?: string | null
          purchase_order_id?: string | null
          status?: string
          subtotal?: number
          supplier_id?: string | null
          tax?: number
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_invoices_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_goods_receipt_id_fkey"
            columns: ["goods_receipt_id"]
            isOneToOne: false
            referencedRelation: "goods_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_invoices_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_price_history: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          currency: string | null
          effective_date: string
          id: string
          price: number
          product_id: string | null
          reference: string | null
          source: string
          supplier_id: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          effective_date?: string
          id?: string
          price?: number
          product_id?: string | null
          reference?: string | null
          source?: string
          supplier_id?: string | null
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string | null
          effective_date?: string
          id?: string
          price?: number
          product_id?: string | null
          reference?: string | null
          source?: string
          supplier_id?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_price_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_price_history_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_price_history_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_price_history_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_products: {
        Row: {
          business_id: string
          created_at: string
          currency: string | null
          id: string
          is_active: boolean
          is_preferred: boolean
          last_purchase_date: string | null
          last_purchase_price: number | null
          lead_time_days: number
          min_order_quantity: number
          notes: string | null
          product_id: string
          purchase_unit: string | null
          supplier_id: string
          supplier_product_name: string | null
          supplier_sku: string | null
          unit_cost: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          currency?: string | null
          id?: string
          is_active?: boolean
          is_preferred?: boolean
          last_purchase_date?: string | null
          last_purchase_price?: number | null
          lead_time_days?: number
          min_order_quantity?: number
          notes?: string | null
          product_id: string
          purchase_unit?: string | null
          supplier_id: string
          supplier_product_name?: string | null
          supplier_sku?: string | null
          unit_cost?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          currency?: string | null
          id?: string
          is_active?: boolean
          is_preferred?: boolean
          last_purchase_date?: string | null
          last_purchase_price?: number | null
          lead_time_days?: number
          min_order_quantity?: number
          notes?: string | null
          product_id?: string
          purchase_unit?: string | null
          supplier_id?: string
          supplier_product_name?: string | null
          supplier_sku?: string | null
          unit_cost?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_products_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_products_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          balance: number
          business_id: string
          city: string | null
          contact_person: string | null
          country: string | null
          created_at: string
          credit_limit: number
          currency: string | null
          email: string | null
          id: string
          name: string
          notes: string | null
          payment_terms: string
          phone: string | null
          state: string | null
          status: string
          supplier_type: string
          tax_number: string | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          balance?: number
          business_id: string
          city?: string | null
          contact_person?: string | null
          country?: string | null
          created_at?: string
          credit_limit?: number
          currency?: string | null
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          payment_terms?: string
          phone?: string | null
          state?: string | null
          status?: string
          supplier_type?: string
          tax_number?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          address?: string | null
          balance?: number
          business_id?: string
          city?: string | null
          contact_person?: string | null
          country?: string | null
          created_at?: string
          credit_limit?: number
          currency?: string | null
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          payment_terms?: string
          phone?: string | null
          state?: string | null
          status?: string
          supplier_type?: string
          tax_number?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_transactions: {
        Row: {
          business_id: string
          counterparty_name: string | null
          counterparty_tin: string | null
          created_at: string
          created_by: string | null
          direction: string
          id: string
          rate: number
          reference: string | null
          source_id: string | null
          source_type: string
          tax_amount: number
          tax_type: string
          taxable_amount: number
          txn_date: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          counterparty_name?: string | null
          counterparty_tin?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          rate?: number
          reference?: string | null
          source_id?: string | null
          source_type: string
          tax_amount?: number
          tax_type: string
          taxable_amount?: number
          txn_date?: string
        }
        Update: {
          business_id?: string
          counterparty_name?: string | null
          counterparty_tin?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          rate?: number
          reference?: string | null
          source_id?: string | null
          source_type?: string
          tax_amount?: number
          tax_type?: string
          taxable_amount?: number
          txn_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_transactions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      team_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          business_id: string
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          role: Database["public"]["Enums"]["app_role"]
          status: string
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          business_id: string
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          business_id?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_invitations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_conversions: {
        Row: {
          business_id: string
          created_at: string
          factor: number
          from_unit: string
          id: string
          product_id: string | null
          to_unit: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          factor?: number
          from_unit: string
          id?: string
          product_id?: string | null
          to_unit: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          factor?: number
          from_unit?: string
          id?: string
          product_id?: string | null
          to_unit?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "unit_conversions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_conversions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_conversions_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      units_of_measure: {
        Row: {
          business_id: string
          category: string
          code: string
          created_at: string
          id: string
          is_base: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          category?: string
          code: string
          created_at?: string
          id?: string
          is_base?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          category?: string
          code?: string
          created_at?: string
          id?: string
          is_base?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_of_measure_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      user_businesses: {
        Row: {
          business_id: string
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_businesses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      warehouses: {
        Row: {
          business_id: string
          code: string | null
          created_at: string
          id: string
          is_active: boolean
          is_default: boolean
          location: string | null
          name: string
          parent_id: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          location?: string | null
          name: string
          parent_id?: string | null
          type?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          location?: string | null
          name?: string
          parent_id?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "warehouses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "warehouses_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      wastage_entries: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          product_id: string
          quantity: number
          reason: string
          total_cost: number
          unit_cost: number
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          product_id: string
          quantity: number
          reason: string
          total_cost?: number
          unit_cost?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          product_id?: string
          quantity?: number
          reason?: string
          total_cost?: number
          unit_cost?: number
          variant_id?: string | null
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wastage_entries_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wastage_entries_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wastage_entries_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wastage_entries_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      withholding_certificates: {
        Row: {
          atc: string
          business_id: string
          certificate_number: string | null
          created_at: string
          created_by: string | null
          direction: string
          form_code: string
          id: string
          income_description: string | null
          payee_address: string | null
          payee_name: string
          payee_tin: string | null
          payer_address: string | null
          payer_name: string
          payer_tin: string | null
          period_from: string
          period_to: string
          rate: number
          reference: string | null
          reference_id: string | null
          reference_type: string | null
          status: string
          taxable_amount: number
          withholding_amount: number
        }
        ComputedFields: never
        Insert: {
          atc: string
          business_id: string
          certificate_number?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          form_code?: string
          id?: string
          income_description?: string | null
          payee_address?: string | null
          payee_name: string
          payee_tin?: string | null
          payer_address?: string | null
          payer_name: string
          payer_tin?: string | null
          period_from: string
          period_to: string
          rate: number
          reference?: string | null
          reference_id?: string | null
          reference_type?: string | null
          status?: string
          taxable_amount: number
          withholding_amount: number
        }
        Update: {
          atc?: string
          business_id?: string
          certificate_number?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          form_code?: string
          id?: string
          income_description?: string | null
          payee_address?: string | null
          payee_name?: string
          payee_tin?: string | null
          payer_address?: string | null
          payer_name?: string
          payer_tin?: string | null
          period_from?: string
          period_to?: string
          rate?: number
          reference?: string | null
          reference_id?: string | null
          reference_type?: string | null
          status?: string
          taxable_amount?: number
          withholding_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "withholding_certificates_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      x_readings: {
        Row: {
          beginning_grand_total: number
          beginning_invoice: string | null
          business_id: string
          cash_added: number
          cash_refunds: number
          cash_removed: number
          cash_sales: number
          created_at: string
          created_by: string | null
          discounts: number
          ending_grand_total: number
          ending_invoice: string | null
          expected_cash: number
          generated_by_name: string | null
          gross_sales: number
          id: string
          location_id: string | null
          net_sales: number
          non_vat_sales: number
          opening_cash: number
          payment_totals: NonNullable<Json>
          period_end: string
          period_start: string
          reading_date: string
          refunds: number
          register_id: string | null
          statutory_discounts: NonNullable<Json>
          transaction_count: number
          vat_amount: number
          vat_exempt_sales: number
          vatable_sales: number
          void_count: number
          voids: number
          x_number: number
          zero_rated_sales: number
        }
        ComputedFields: never
        Insert: {
          beginning_grand_total?: number
          beginning_invoice?: string | null
          business_id: string
          cash_added?: number
          cash_refunds?: number
          cash_removed?: number
          cash_sales?: number
          created_at?: string
          created_by?: string | null
          discounts?: number
          ending_grand_total?: number
          ending_invoice?: string | null
          expected_cash?: number
          generated_by_name?: string | null
          gross_sales?: number
          id?: string
          location_id?: string | null
          net_sales?: number
          non_vat_sales?: number
          opening_cash?: number
          payment_totals?: NonNullable<Json>
          period_end?: string
          period_start: string
          reading_date: string
          refunds?: number
          register_id?: string | null
          statutory_discounts?: NonNullable<Json>
          transaction_count?: number
          vat_amount?: number
          vat_exempt_sales?: number
          vatable_sales?: number
          void_count?: number
          voids?: number
          x_number: number
          zero_rated_sales?: number
        }
        Update: {
          beginning_grand_total?: number
          beginning_invoice?: string | null
          business_id?: string
          cash_added?: number
          cash_refunds?: number
          cash_removed?: number
          cash_sales?: number
          created_at?: string
          created_by?: string | null
          discounts?: number
          ending_grand_total?: number
          ending_invoice?: string | null
          expected_cash?: number
          generated_by_name?: string | null
          gross_sales?: number
          id?: string
          location_id?: string | null
          net_sales?: number
          non_vat_sales?: number
          opening_cash?: number
          payment_totals?: NonNullable<Json>
          period_end?: string
          period_start?: string
          reading_date?: string
          refunds?: number
          register_id?: string | null
          statutory_discounts?: NonNullable<Json>
          transaction_count?: number
          vat_amount?: number
          vat_exempt_sales?: number
          vatable_sales?: number
          void_count?: number
          voids?: number
          x_number?: number
          zero_rated_sales?: number
        }
        Relationships: [
          {
            foreignKeyName: "x_readings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "x_readings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "x_readings_register_id_fkey"
            columns: ["register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
        ]
      }
      z_readings: {
        Row: {
          beginning_grand_total: number
          beginning_invoice: string | null
          business_id: string
          cash_added: number
          cash_refunds: number
          cash_removed: number
          cash_sales: number
          cash_variance: number | null
          counted_cash: number | null
          created_at: string
          created_by: string | null
          discounts: number
          ending_grand_total: number
          ending_invoice: string | null
          expected_cash: number
          generated_by_name: string | null
          gross_sales: number
          id: string
          location_id: string | null
          net_sales: number
          non_vat_sales: number
          opening_cash: number
          payment_totals: NonNullable<Json>
          reading_date: string
          refunds: number
          register_id: string | null
          reset_counter: number
          sequence_enforced: boolean
          statutory_discounts: NonNullable<Json>
          transaction_count: number
          vat_amount: number
          vat_exempt_sales: number
          vatable_sales: number
          void_count: number
          voids: number
          z_number: number
          zero_rated_sales: number
        }
        ComputedFields: never
        Insert: {
          beginning_grand_total?: number
          beginning_invoice?: string | null
          business_id: string
          cash_added?: number
          cash_refunds?: number
          cash_removed?: number
          cash_sales?: number
          cash_variance?: number | null
          counted_cash?: number | null
          created_at?: string
          created_by?: string | null
          discounts?: number
          ending_grand_total?: number
          ending_invoice?: string | null
          expected_cash?: number
          generated_by_name?: string | null
          gross_sales?: number
          id?: string
          location_id?: string | null
          net_sales?: number
          non_vat_sales?: number
          opening_cash?: number
          payment_totals?: NonNullable<Json>
          reading_date: string
          refunds?: number
          register_id?: string | null
          reset_counter?: number
          sequence_enforced?: boolean
          statutory_discounts?: NonNullable<Json>
          transaction_count?: number
          vat_amount?: number
          vat_exempt_sales?: number
          vatable_sales?: number
          void_count?: number
          voids?: number
          z_number: number
          zero_rated_sales?: number
        }
        Update: {
          beginning_grand_total?: number
          beginning_invoice?: string | null
          business_id?: string
          cash_added?: number
          cash_refunds?: number
          cash_removed?: number
          cash_sales?: number
          cash_variance?: number | null
          counted_cash?: number | null
          created_at?: string
          created_by?: string | null
          discounts?: number
          ending_grand_total?: number
          ending_invoice?: string | null
          expected_cash?: number
          generated_by_name?: string | null
          gross_sales?: number
          id?: string
          location_id?: string | null
          net_sales?: number
          non_vat_sales?: number
          opening_cash?: number
          payment_totals?: NonNullable<Json>
          reading_date?: string
          refunds?: number
          register_id?: string | null
          reset_counter?: number
          sequence_enforced?: boolean
          statutory_discounts?: NonNullable<Json>
          transaction_count?: number
          vat_amount?: number
          vat_exempt_sales?: number
          vatable_sales?: number
          void_count?: number
          voids?: number
          z_number?: number
          zero_rated_sales?: number
        }
        Relationships: [
          {
            foreignKeyName: "z_readings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "z_readings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "z_readings_register_id_fkey"
            columns: ["register_id"]
            isOneToOne: false
            referencedRelation: "cash_registers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      payments: {
        Row: {
          amount_applied: number | null
          amount_tendered: number | null
          business_id: string | null
          change_amount: number | null
          created_at: string | null
          created_by: string | null
          ewt_certificate_no: string | null
          ewt_withheld_amount: number | null
          id: string | null
          notes: string | null
          payment_date: string | null
          payment_method: string | null
          payment_reference_no: string | null
          sales_document_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_applied?: never
          amount_tendered?: never
          business_id?: string | null
          change_amount?: number | null
          created_at?: string | null
          created_by?: string | null
          ewt_certificate_no?: string | null
          ewt_withheld_amount?: number | null
          id?: string | null
          notes?: string | null
          payment_date?: string | null
          payment_method?: never
          payment_reference_no?: string | null
          sales_document_id?: string | null
        }
        Update: {
          amount_applied?: never
          amount_tendered?: never
          business_id?: string | null
          change_amount?: number | null
          created_at?: string | null
          created_by?: string | null
          ewt_certificate_no?: string | null
          ewt_withheld_amount?: number | null
          id?: string | null
          notes?: string | null
          payment_date?: string | null
          payment_method?: never
          payment_reference_no?: string | null
          sales_document_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_sale_id_fkey"
            columns: ["sales_document_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_payments_sale_id_fkey"
            columns: ["sales_document_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_document_items: {
        Row: {
          business_id: string | null
          description: string | null
          id: string | null
          line_total: number | null
          product_id: string | null
          quantity: number | null
          sales_document_id: string | null
          tax_type: string | null
          unit_price: number | null
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          description?: never
          id?: string | null
          line_total?: never
          product_id?: string | null
          quantity?: number | null
          sales_document_id?: string | null
          tax_type?: string | null
          unit_price?: number | null
        }
        Update: {
          business_id?: string | null
          description?: never
          id?: string | null
          line_total?: never
          product_id?: string | null
          quantity?: number | null
          sales_document_id?: string | null
          tax_type?: string | null
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sales_document_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sales_document_id"]
            isOneToOne: false
            referencedRelation: "sales_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_documents: {
        Row: {
          amount_paid: number | null
          balance_due: number | null
          business_id: string | null
          channel: string | null
          created_at: string | null
          created_by: string | null
          customer_address: string | null
          customer_business_style: string | null
          customer_id: string | null
          customer_registered_name: string | null
          customer_tin: string | null
          discount: number | null
          document_number: string | null
          document_series_id: string | null
          due_date: string | null
          ewt_amount: number | null
          ewt_rate: number | null
          finalized_at: string | null
          id: string | null
          issue_date: string | null
          notes: string | null
          payment_terms: string | null
          print_snapshot: Json | null
          reprint_count: number | null
          status: string | null
          subtotal: number | null
          total_amount: number | null
          updated_at: string | null
          vat_amount: number | null
          vat_exempt_sales: number | null
          vatable_sales: number | null
          void_reason: string | null
          voided_at: string | null
          zero_rated_sales: number | null
        }
        ComputedFields: never
        Insert: {
          amount_paid?: number | null
          balance_due?: number | null
          business_id?: string | null
          channel?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_address?: string | null
          customer_business_style?: string | null
          customer_id?: string | null
          customer_registered_name?: string | null
          customer_tin?: string | null
          discount?: number | null
          document_number?: string | null
          document_series_id?: string | null
          due_date?: string | null
          ewt_amount?: number | null
          ewt_rate?: number | null
          finalized_at?: string | null
          id?: string | null
          issue_date?: string | null
          notes?: string | null
          payment_terms?: string | null
          print_snapshot?: Json | null
          reprint_count?: number | null
          status?: string | null
          subtotal?: number | null
          total_amount?: number | null
          updated_at?: string | null
          vat_amount?: number | null
          vat_exempt_sales?: number | null
          vatable_sales?: number | null
          void_reason?: string | null
          voided_at?: string | null
          zero_rated_sales?: number | null
        }
        Update: {
          amount_paid?: number | null
          balance_due?: number | null
          business_id?: string | null
          channel?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_address?: string | null
          customer_business_style?: string | null
          customer_id?: string | null
          customer_registered_name?: string | null
          customer_tin?: string | null
          discount?: number | null
          document_number?: string | null
          document_series_id?: string | null
          due_date?: string | null
          ewt_amount?: number | null
          ewt_rate?: number | null
          finalized_at?: string | null
          id?: string | null
          issue_date?: string | null
          notes?: string | null
          payment_terms?: string | null
          print_snapshot?: Json | null
          reprint_count?: number | null
          status?: string | null
          subtotal?: number | null
          total_amount?: number | null
          updated_at?: string | null
          vat_amount?: number | null
          vat_exempt_sales?: number | null
          vatable_sales?: number | null
          void_reason?: string | null
          voided_at?: string | null
          zero_rated_sales?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_document_series_id_fkey"
            columns: ["document_series_id"]
            isOneToOne: false
            referencedRelation: "document_series"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _audit: {
        Args: {
          _action: string
          _business_id: string
          _module: string
          _new: Json
          _old: Json
          _record_id: string
        }
        Returns: undefined
      }
      _next_doc: {
        Args: { _business_id: string; _prefix: string }
        Returns: string
      }
      accept_team_invitation: { Args: { _token: string }; Returns: string }
      apply_qrph_payment: {
        Args: {
          _amount_centavos: number
          _intent_id: string
          _payment_id: string
        }
        Returns: string
      }
      approve_negative_stock_sale: {
        Args: { _pin: string; _sale_id: string }
        Returns: Json
      }
      ar_aging: {
        Args: { _as_of: string; _business_id: string }
        Returns: {
          current_amt: number
          customer_id: string
          customer_name: string
          d1_30: number
          d121_plus: number
          d31_60: number
          d61_90: number
          d91_120: number
          open_items: number
          total: number
        }[]
      }
      business_has_costed_stock: {
        Args: { _business_id: string }
        Returns: boolean
      }
      business_has_feature: {
        Args: { _business_id: string; _key: string }
        Returns: boolean
      }
      business_role: {
        Args: { _business_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      business_today: { Args: { _business_id: string }; Returns: string }
      calculate_sale_header_totals: {
        Args: {
          _discount_type: string
          _discount_value: number
          _item_discount: number
          _item_subtotal: number
          _item_tax: number
          _other_charges?: number
          _shipping?: number
        }
        Returns: {
          discount: number
          subtotal: number
          tax: number
          total: number
        }[]
      }
      can_manage_sensitive: { Args: { _business_id: string }; Returns: boolean }
      can_write_business: { Args: { _business_id: string }; Returns: boolean }
      cancel_draft_sale: {
        Args: { _reason: string; _sale_id: string }
        Returns: undefined
      }
      cancel_purchase_order: {
        Args: { _purchase_order_id: string; _reason: string }
        Returns: undefined
      }
      capability_enabled: {
        Args: { _business_id: string; _key: string }
        Returns: boolean
      }
      close_day_z: {
        Args: {
          _business_id: string
          _counted_cash?: number
          _date: string
          _register_id?: string
        }
        Returns: string
      }
      close_register: {
        Args: { _actual: number; _reason: string; _register_id: string }
        Returns: number
      }
      complete_pos_sale: { Args: { _payload: Json }; Returns: Json }
      complete_sale: { Args: { _sale_id: string }; Returns: undefined }
      confirm_goods_receipt: {
        Args: { _receipt_id: string }
        Returns: undefined
      }
      create_complete_pos_sale: {
        Args: { _items: Json; _payments: Json; _pin?: string; _sale: Json }
        Returns: Json
      }
      create_complete_pos_sale_legacy: {
        Args: { _items: Json; _payments: Json; _pin?: string; _sale: Json }
        Returns: Json
      }
      create_sale: {
        Args: { header: Json; items: Json; payments?: Json }
        Returns: string
      }
      create_stock_transfer: {
        Args: {
          _dest_business_id: string
          _dest_warehouse_id: string
          _items: Json
          _notes?: string
          _source_business_id: string
          _source_warehouse_id: string
        }
        Returns: string
      }
      current_partner_id: { Args: Record<PropertyKey, never>; Returns: string }
      enforce_sale_header_totals: {
        Args: { _sale_id: string }
        Returns: undefined
      }
      ensure_default_bir_coa: {
        Args: { _business_id: string }
        Returns: undefined
      }
      expire_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: {
          checkouts_expired: number
          subscriptions_ended: number
          trials_expired: number
        }[]
      }
      finalize_pos_bir_document: {
        Args: {
          _client_tx_id?: string
          _customer_address?: string
          _customer_business_style?: string
          _customer_registered_name?: string
          _customer_tin?: string
          _sale_id: string
          _terminal_id?: string
        }
        Returns: Json
      }
      gen_referral_code: { Args: { _len?: number }; Returns: string }
      generate_x_reading: {
        Args: {
          _business_id: string
          _cash_added?: number
          _cash_removed?: number
          _date?: string
          _expected_cash?: number
          _generated_by_name?: string
          _opening_cash?: number
          _register_id?: string
          _since?: string
        }
        Returns: Json
      }
      get_business_earliest_transaction_date: {
        Args: { _business_id: string }
        Returns: string
      }
      get_business_period_aggregate: {
        Args: {
          _bucket?: string
          _business_id: string
          _from: string
          _timezone?: string
          _to: string
        }
        Returns: Json
      }
      get_plan_entitlements: {
        Args: Record<PropertyKey, never>
        Returns: {
          enabled: boolean
          feature_key: string
          limit_value: number
          plan_id: string
        }[]
      }
      get_software_provider_settings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_team_invitation: {
        Args: { _token: string }
        Returns: {
          business_name: string
          email: string
          expired: boolean
          role: Database["public"]["Enums"]["app_role"]
          status: string
        }[]
      }
      goods_receipt_input_vat_totals: {
        Args: { _receipt_id: string }
        Returns: {
          tax_amount: number
          taxable_amount: number
        }[]
      }
      has_finalized_payslips_in_range: {
        Args: {
          _business_id: string
          _country_code: string
          _effective_from: string
          _effective_to: string
          _legal_entity_id: string
          _ruleset_id: string
        }
        Returns: boolean
      }
      is_business_admin: { Args: { _business_id: string }; Returns: boolean }
      is_business_member: { Args: { _business_id: string }; Returns: boolean }
      is_manual_cash_drawer_txn: {
        Args: { _category: string; _description: string; _type: string }
        Returns: boolean
      }
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      issue_sales_invoice: { Args: { _sale_id: string }; Returns: Json }
      item_unit_conversion_is_used: {
        Args: {
          _business_id: string
          _product_id: string
          _unit: string
          _variant_id: string
        }
        Returns: boolean
      }
      log_audit_event: {
        Args: {
          _action: string
          _business_id: string
          _module: string
          _new_value?: Json
          _old_value?: Json
          _record_id?: string
        }
        Returns: string
      }
      log_auth_event: { Args: { _action: string }; Returns: undefined }
      log_document_event: {
        Args: {
          _action: string
          _business_id: string
          _details?: Json
          _module: string
          _record_id: string
        }
        Returns: string
      }
      log_document_reprint: { Args: { _sale_id: string }; Returns: Json }
      log_gov_id_reveal: {
        Args: { _business_id: string; _employee_id: string; _id_type: string }
        Returns: undefined
      }
      low_stock_threshold: {
        Args: { _min: number; _reorder: number; _rule: string }
        Returns: number
      }
      movement_sign: { Args: { _type: string }; Returns: number }
      next_doc_number:
        | { Args: { _business_id: string; _prefix: string }; Returns: string }
        | {
            Args: {
              _business_id: string
              _prefix: string
              _scope_id: string
              _scope_type: string
            }
            Returns: string
          }
      next_document_number: {
        Args: { _business_id: string; _channel: string; _terminal_id?: string }
        Returns: {
          document_number: string
          permit_no: string
          series_id: string
        }[]
      }
      next_payment_reference: {
        Args: { _business_id: string }
        Returns: string
      }
      notify_business: {
        Args: {
          _business_id: string
          _link: string
          _message: string
          _title: string
          _type: string
        }
        Returns: undefined
      }
      payment_terms_days: { Args: { _terms: string }; Returns: number }
      payroll_backfill_run: { Args: { p_dry?: boolean }; Returns: Json }
      payroll_gov_id_db_crypto_ready: {
        Args: { _business_id: string }
        Returns: boolean
      }
      post_purchase_return: { Args: { _return_id: string }; Returns: undefined }
      post_sales_journal_entry: {
        Args: {
          _business_id: string
          _description: string
          _entry_date: string
          _lines: Json
          _reference_id: string
          _reference_type: string
        }
        Returns: string
      }
      post_sales_return: { Args: { _return_id: string }; Returns: undefined }
      produce_from_bom: {
        Args: { _batches?: number; _bom_id: string }
        Returns: number
      }
      produce_made_from: {
        Args: { _product_id: string; _quantity: number }
        Returns: number
      }
      purge_expired_shadow_evaluations: {
        Args: { p_retention_days?: number }
        Returns: number
      }
      recalc_made_from_cost: {
        Args: { _product_id: string }
        Returns: undefined
      }
      recalc_product_cost_from_bom: {
        Args: { _product_id: string }
        Returns: undefined
      }
      receive_stock_transfer: {
        Args: { _lines?: Json; _transfer_id: string }
        Returns: string
      }
      record_document_payment: { Args: { _payload: Json }; Returns: Json }
      record_wastage: {
        Args: {
          _note?: string
          _product_id: string
          _quantity: number
          _reason: string
          _variant_id: string
          _warehouse_id?: string
        }
        Returns: string
      }
      reject_stock_transfer: {
        Args: { _reason: string; _transfer_id: string }
        Returns: undefined
      }
      require_capability: {
        Args: { _business_id: string; _key: string; _label: string }
        Returns: undefined
      }
      reveal_employee_gov_id_db_encrypted: {
        Args: {
          _business_id: string
          _country_code: string
          _employee_id: string
          _id_type: string
        }
        Returns: Json
      }
      sale_line_totals: {
        Args: {
          _discount: number
          _discount_type: string
          _quantity: number
          _tax_inclusive: boolean
          _tax_rate: number
          _unit_price: number
        }
        Returns: {
          discount: number
          gross: number
          net: number
          tax: number
          total: number
        }[]
      }
      save_employee_gov_id_db_encrypted: {
        Args: {
          _business_id: string
          _country_code: string
          _employee_id: string
          _id_type: string
          _plaintext: string
        }
        Returns: Json
      }
      save_sales_invoice_draft: { Args: { _payload: Json }; Returns: Json }
      scan_business_alerts: { Args: { _business_id: string }; Returns: number }
      seed_business_defaults: {
        Args: { _business_id: string }
        Returns: undefined
      }
      set_negative_stock_pin: {
        Args: { _business_id: string; _pin: string }
        Returns: undefined
      }
      validate_return_identity: {
        Args: {
          _batch_id: string
          _business_id: string
          _label: string
          _product_id: string
          _quantity: number
          _serial_ids: string[]
          _variant_id: string
          _warehouse_id: string
        }
        Returns: undefined
      }
      validate_sale_tax_for_items: {
        Args: {
          _business_id: string
          _discount_type: string
          _discount_value: number
          _sale_id: string
          _submitted_tax: number
          _subtotal: number
          _tax_inclusive: boolean
        }
        Returns: undefined
      }
      void_sale: {
        Args: { _reason: string; _sale_id: string }
        Returns: undefined
      }
      void_sales_document: {
        Args: { _approved_by?: string; _reason: string; _sale_id: string }
        Returns: Json
      }
      x_reading_preview: {
        Args: {
          _business_id: string
          _date?: string
          _register_id?: string
          _since?: string
        }
        Returns: Json
      }
      z_reading_preview: {
        Args: { _business_id: string; _date: string; _register_id?: string }
        Returns: Json
      }
    }
    Enums: {
      app_role:
        | "owner"
        | "admin"
        | "manager"
        | "accountant"
        | "cashier"
        | "inventory_staff"
        | "warehouse_staff"
        | "employee"
        | "auditor"
        | "hr"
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
    Enums: {
      app_role: [
        "owner",
        "admin",
        "manager",
        "accountant",
        "cashier",
        "inventory_staff",
        "warehouse_staff",
        "employee",
        "auditor",
        "hr",
      ],
    },
  },
} as const
