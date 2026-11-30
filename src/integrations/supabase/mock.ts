type MockQueryResult<T = unknown> = {
  data: T;
  error: null;
  count: number;
};

type ResolveFn<T = unknown> = (value: MockQueryResult<T>) => unknown;

function createMockQueryBuilder(isSingle = false) {
  let single = isSingle;
  const builder: Record<string, unknown> & PromiseLike<MockQueryResult> = {
    then<TResult1 = MockQueryResult, TResult2 = never>(
      onfulfilled?: ((value: MockQueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      const result: MockQueryResult = {
        data: single ? null : [],
        error: null,
        count: 0,
      };
      return Promise.resolve(result).then(
        onfulfilled as ResolveFn | undefined,
        onrejected ?? undefined,
      ) as Promise<TResult1 | TResult2>;
    },
  };

  const chainMethods = [
    "select",
    "insert",
    "update",
    "upsert",
    "delete",
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "like",
    "ilike",
    "is",
    "in",
    "contains",
    "containedBy",
    "rangeGt",
    "rangeGte",
    "rangeLt",
    "rangeLte",
    "rangeAdjacent",
    "overlaps",
    "textSearch",
    "match",
    "not",
    "or",
    "filter",
    "order",
    "limit",
    "range",
    "abortSignal",
    "csv",
    "returns",
    "throwOnError",
  ];

  for (const method of chainMethods) {
    builder[method] = () => builder;
  }

  builder.single = () => {
    single = true;
    return builder;
  };
  builder.maybeSingle = () => {
    single = true;
    return builder;
  };

  return builder;
}

const NOT_CONFIGURED_ERROR = {
  name: "SupabaseNotConfiguredError",
  message:
    "Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your environment.",
};

export function createMockSupabaseClient() {
  const channelStub = {
    on() {
      return channelStub;
    },
    subscribe() {
      return channelStub;
    },
    async unsubscribe() {
      return "ok";
    },
  };

  return {
    from() {
      return createMockQueryBuilder(false);
    },
    rpc() {
      return Promise.resolve({ data: null, error: null });
    },
    channel() {
      return channelStub;
    },
    async removeChannel() {
      return "ok";
    },
    storage: {
      from() {
        return {
          upload: async () => ({ data: null, error: NOT_CONFIGURED_ERROR }),
          download: async () => ({ data: null, error: NOT_CONFIGURED_ERROR }),
          getPublicUrl: () => ({ data: { publicUrl: "" } }),
          createSignedUrl: async () => ({ data: null, error: null }),
          remove: async () => ({ data: [], error: null }),
          list: async () => ({ data: [], error: null }),
        };
      },
    },
    functions: {
      invoke: async () => ({ data: null, error: NOT_CONFIGURED_ERROR }),
    },
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      getClaims: async () => ({ data: null, error: NOT_CONFIGURED_ERROR }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: NOT_CONFIGURED_ERROR,
      }),
      signInWithOAuth: async () => ({
        data: { provider: "google", url: "" },
        error: NOT_CONFIGURED_ERROR,
      }),
      signUp: async () => ({
        data: { user: null, session: null },
        error: NOT_CONFIGURED_ERROR,
      }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ data: {}, error: NOT_CONFIGURED_ERROR }),
      setSession: async () => ({ data: { user: null, session: null }, error: null }),
      updateUser: async () => ({ data: { user: null }, error: NOT_CONFIGURED_ERROR }),
      exchangeCodeForSession: async () => ({
        data: { user: null, session: null },
        error: NOT_CONFIGURED_ERROR,
      }),
      admin: {
        createUser: async () => ({ data: { user: null }, error: NOT_CONFIGURED_ERROR }),
        deleteUser: async () => ({ data: { user: null }, error: null }),
        listUsers: async () => ({ data: { users: [] }, error: null }),
      },
    },
  };
}
