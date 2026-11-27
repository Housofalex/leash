/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/leash.json`.
 */
export type Leash = {
  "address": "qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK",
  "metadata": {
    "name": "leash",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "agentPay",
      "discriminator": [
        191,
        210,
        112,
        56,
        82,
        215,
        140,
        233
      ],
      "accounts": [
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "leash.owner",
                "account": "leash"
              },
              {
                "kind": "account",
                "path": "leash.agent",
                "account": "leash"
              }
            ]
          }
        },
        {
          "name": "agent",
          "signer": true,
          "relations": [
            "leash"
          ]
        },
        {
          "name": "recipient",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "closeLeash",
      "discriminator": [
        72,
        147,
        159,
        193,
        136,
        87,
        222,
        126
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "leash"
          ]
        },
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "leash.owner",
                "account": "leash"
              },
              {
                "kind": "account",
                "path": "leash.agent",
                "account": "leash"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "createLeash",
      "discriminator": [
        78,
        13,
        81,
        231,
        46,
        252,
        193,
        74
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "arg",
                "path": "agent"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "agent",
          "type": "pubkey"
        },
        {
          "name": "dailyLimit",
          "type": "u64"
        },
        {
          "name": "perTxLimit",
          "type": "u64"
        },
        {
          "name": "allowlist",
          "type": {
            "vec": "pubkey"
          }
        }
      ]
    },
    {
      "name": "deposit",
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "leash"
          ]
        },
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "leash.owner",
                "account": "leash"
              },
              {
                "kind": "account",
                "path": "leash.agent",
                "account": "leash"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setPaused",
      "discriminator": [
        91,
        60,
        125,
        192,
        176,
        225,
        166,
        218
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "leash"
          ]
        },
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "leash.owner",
                "account": "leash"
              },
              {
                "kind": "account",
                "path": "leash.agent",
                "account": "leash"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "paused",
          "type": "bool"
        }
      ]
    },
    {
      "name": "updateRules",
      "discriminator": [
        9,
        156,
        238,
        50,
        25,
        101,
        141,
        28
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "leash"
          ]
        },
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "leash.owner",
                "account": "leash"
              },
              {
                "kind": "account",
                "path": "leash.agent",
                "account": "leash"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "dailyLimit",
          "type": "u64"
        },
        {
          "name": "perTxLimit",
          "type": "u64"
        },
        {
          "name": "allowlist",
          "type": {
            "vec": "pubkey"
          }
        }
      ]
    },
    {
      "name": "upgradeLeash",
      "discriminator": [
        226,
        64,
        147,
        201,
        160,
        198,
        143,
        35
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true
        },
        {
          "name": "leash",
          "docs": [
            "yet. Validated by hand: program-owned, Leash discriminator, stored owner == signer, canonical PDA."
          ],
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "withdraw",
      "discriminator": [
        183,
        18,
        70,
        156,
        148,
        109,
        161,
        34
      ],
      "accounts": [
        {
          "name": "owner",
          "writable": true,
          "signer": true,
          "relations": [
            "leash"
          ]
        },
        {
          "name": "leash",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "leash.owner",
                "account": "leash"
              },
              {
                "kind": "account",
                "path": "leash.agent",
                "account": "leash"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "leash",
      "discriminator": [
        38,
        162,
        123,
        71,
        194,
        227,
        28,
        149
      ]
    }
  ],
  "events": [
    {
      "name": "paymentMade",
      "discriminator": [
        227,
        251,
        123,
        16,
        133,
        220,
        83,
        242
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "paused",
      "msg": "The leash is paused: the agent cannot pay right now"
    },
    {
      "code": 6001,
      "name": "recipientNotAllowed",
      "msg": "The recipient is not in the allowlist"
    },
    {
      "code": 6002,
      "name": "overTxLimit",
      "msg": "The amount is above the per-transaction limit"
    },
    {
      "code": 6003,
      "name": "overDailyLimit",
      "msg": "This payment would go over the daily limit"
    },
    {
      "code": 6004,
      "name": "unauthorized",
      "msg": "You are not allowed to do this"
    },
    {
      "code": 6005,
      "name": "allowlistTooLong",
      "msg": "The allowlist can have at most 10 addresses"
    },
    {
      "code": 6006,
      "name": "invalidLimits",
      "msg": "The per-transaction limit cannot be bigger than the daily limit"
    },
    {
      "code": 6007,
      "name": "insufficientFunds",
      "msg": "Not enough SOL in the leash (it must keep its rent minimum)"
    },
    {
      "code": 6008,
      "name": "mathOverflow",
      "msg": "A number got too big or too small"
    },
    {
      "code": 6009,
      "name": "leashNeedsUpgrade",
      "msg": "This leash uses an older layout: the owner must upgrade it first"
    },
    {
      "code": 6010,
      "name": "alreadyUpgraded",
      "msg": "This leash is already upgraded"
    }
  ],
  "types": [
    {
      "name": "leash",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "agent",
            "type": "pubkey"
          },
          {
            "name": "dailyLimit",
            "type": "u64"
          },
          {
            "name": "perTxLimit",
            "type": "u64"
          },
          {
            "name": "spentToday",
            "type": "u64"
          },
          {
            "name": "windowStart",
            "type": "i64"
          },
          {
            "name": "paused",
            "type": "bool"
          },
          {
            "name": "allowlist",
            "type": {
              "vec": "pubkey"
            }
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "hourlySpent",
            "type": {
              "array": [
                "u64",
                25
              ]
            }
          },
          {
            "name": "lastHour",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "paymentMade",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "leash",
            "type": "pubkey"
          },
          {
            "name": "agent",
            "type": "pubkey"
          },
          {
            "name": "recipient",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "spentToday",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "daySeconds",
      "type": "i64",
      "value": "86400"
    },
    {
      "name": "hourSeconds",
      "type": "i64",
      "value": "3600"
    },
    {
      "name": "leashSeed",
      "type": "bytes",
      "value": "[108, 101, 97, 115, 104]"
    },
    {
      "name": "maxAllowlist",
      "type": "u8",
      "value": "10"
    }
  ]
};
