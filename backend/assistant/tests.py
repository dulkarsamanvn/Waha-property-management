"""
Ask Waha. Claude is replaced by a scripted fake, so these run offline and free; what they check is ours:
the tools are scoped to the signed-in user, and refusals reach the model as tool errors.
"""

import json
from decimal import Decimal
from types import SimpleNamespace
from unittest import mock

from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.models import User
from assistant.tools import run_tool
from properties.models import Building, Room
from tenancy.models import Agreement, RentCharge, Tenant


def text(t):
    return SimpleNamespace(type="text", text=t)


def tool_use(name, args, id_="tu_1"):
    return SimpleNamespace(type="tool_use", name=name, input=args, id=id_)


def reply(stop_reason, *blocks):
    return SimpleNamespace(stop_reason=stop_reason, content=list(blocks))


class AssistantTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user("o@t.io", "o@t.io", "x", role="OWNER", first_name="Omar")
        cls.a = User.objects.create_user("a@t.io", "a@t.io", "x", role="MANAGER", first_name="Amal")
        cls.b = User.objects.create_user("b@t.io", "b@t.io", "x", role="MANAGER", first_name="Badr")
        cls.bld_a = Building.objects.create(code="T-01", name="Alpha", area="X", manager=cls.a)
        cls.bld_b = Building.objects.create(code="T-02", name="Beta", area="Y", manager=cls.b)
        for bld, name in ((cls.bld_a, "Alice Debtor"), (cls.bld_b, "Bob Debtor")):
            room = Room.objects.create(building=bld, number="0101", floor=1, room_type="STUDIO",
                                       monthly_rent=Decimal("3000"), status="OCCUPIED")
            tenant = Tenant.objects.create(full_name=name, phone="+971500000001", id_number=f"784-{bld.pk}")
            ag = Agreement.objects.create(tenant=tenant, room=room, start_date="2026-01-01", end_date="2026-12-31",
                                          rent_amount=Decimal("3000"), frequency="MONTHLY", deposit=Decimal("0"))
            RentCharge.objects.create(agreement=ag, due_date="2026-10-01", amount=Decimal("3000"))

    def setUp(self):
        cache.clear()

    # ---- tools are scoped to the user --------------------------------------------
    def test_manager_tools_see_only_their_buildings(self):
        out, err = run_tool(self.a, "portfolio_overview", {})
        self.assertFalse(err)
        self.assertEqual([b["code"] for b in json.loads(out)["buildings"]], ["T-01"])

        out, err = run_tool(self.a, "overdue_tenants", {})
        self.assertEqual([t["tenant"] for t in json.loads(out)["tenants"]], ["Alice Debtor"])

        out, err = run_tool(self.a, "overdue_tenants", {"building_code": "t-02"})   # someone else's building
        self.assertTrue(err)
        self.assertIn("is available to you", out)
        self.assertNotIn("Bob", out)

        out, err = run_tool(self.a, "find_tenant", {"query": "Bob"})
        self.assertEqual(json.loads(out)["matches"], 0)

        out, err = run_tool(self.a, "manager_performance", {})
        self.assertTrue(err)

    def test_owner_tools_see_everything(self):
        out, _ = run_tool(self.owner, "overdue_tenants", {"min_days_overdue": 30})
        data = json.loads(out)
        self.assertEqual(data["matching_tenants"], 2)
        self.assertEqual(data["total_owed"], 6000.0)
        out, err = run_tool(self.owner, "manager_performance", {})
        self.assertFalse(err)

    def test_bad_tool_calls_become_errors_not_crashes(self):
        self.assertTrue(run_tool(self.a, "drop_tables", {})[1])
        self.assertTrue(run_tool(self.a, "overdue_tenants", {"nonsense": 1})[1])

    # ---- the loop ----------------------------------------------------------------------
    @override_settings(ASSISTANT_PROVIDER="anthropic")
    @mock.patch("assistant.service.anthropic.Anthropic")
    def test_loop_runs_tools_as_the_user_and_reports_lookups(self, client_cls):
        create = client_cls.return_value.beta.messages.create
        create.side_effect = [
            reply("tool_use", tool_use("overdue_tenants", {"building_code": "T-02"})),
            reply("end_turn", text("You don't have access to T-02.")),
        ]
        self.client.force_authenticate(self.a)
        res = self.client.post("/api/assistant/ask/", {"messages": [{"role": "user", "content": "Who owes rent in T-02?"}]},
                               format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["reply"], "You don't have access to T-02.")
        self.assertEqual(res.data["lookups"], [{"tool": "overdue_tenants", "label": "Overdue tenants · T-02", "error": True}])

        second = create.call_args_list[1].kwargs
        result = second["messages"][-1]["content"][0]
        self.assertEqual(result["type"], "tool_result")
        self.assertTrue(result["is_error"])
        self.assertNotIn("Bob", result["content"])                       # the other building's data never left
        self.assertIn("T-01", second["system"])                          # system prompt lists only her buildings
        self.assertNotIn("T-02 (Beta)", second["system"])
        self.assertEqual(second["model"], "claude-opus-5-5")

    @override_settings(ASSISTANT_PROVIDER="anthropic")
    @mock.patch("assistant.service.anthropic.Anthropic")
    def test_missing_credentials_and_validation(self, client_cls):
        import anthropic
        client_cls.return_value.beta.messages.create.side_effect = anthropic.AnthropicError("no key")
        self.client.force_authenticate(self.owner)
        res = self.client.post("/api/assistant/ask/", {"messages": [{"role": "user", "content": "hi"}]}, format="json")
        self.assertEqual(res.status_code, 503)
        self.assertIn("ANTHROPIC_API_KEY", res.data["detail"])
        bad = self.client.post("/api/assistant/ask/", {"messages": [{"role": "assistant", "content": "hi"}]}, format="json")
        self.assertEqual(bad.status_code, 400)

    def test_requires_sign_in(self):
        self.assertEqual(self.client.post("/api/assistant/ask/", {"messages": [{"role": "user", "content": "hi"}]},
                                          format="json").status_code, 401)


    # ---- Gemini ---------------------------------------------------------------------------
    @override_settings(ASSISTANT_PROVIDER="gemini", GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-test")
    @mock.patch("assistant.service.genai.Client")
    def test_gemini_loop_uses_the_same_scoped_tools(self, client_cls):
        generate = client_cls.return_value.models.generate_content
        model_turn = SimpleNamespace(role="model", parts=[])
        generate.side_effect = [
            SimpleNamespace(function_calls=[SimpleNamespace(name="overdue_tenants", args={"building_code": "T-02"}, id="c1"),
                                            SimpleNamespace(name="overdue_tenants", args={"min_days_overdue": 30.0}, id="c2")],
                            candidates=[SimpleNamespace(content=model_turn)], text=None),
            SimpleNamespace(function_calls=None, candidates=[], text="Alice Debtor owes AED 3,000. T-02 is not yours."),
        ]
        self.client.force_authenticate(self.a)
        res = self.client.post("/api/assistant/ask/", {"messages": [{"role": "user", "content": "Who owes rent?"}]},
                               format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["model"], "Gemini · gemini-test")
        self.assertEqual([l["error"] for l in res.data["lookups"]], [True, False])

        second = generate.call_args_list[1].kwargs
        self.assertEqual(second["model"], "gemini-test")
        self.assertTrue(second["config"].automatic_function_calling.disable)   # we run the tools, not the SDK
        self.assertIn("T-01", second["config"].system_instruction)
        contents = second["contents"]
        self.assertIs(contents[1], model_turn)                                  # model turn passed back unchanged
        refused, allowed = [p.function_response for p in contents[2].parts]
        self.assertIn("error", refused.response)
        self.assertNotIn("Bob", json.dumps(refused.response))
        self.assertEqual([t["tenant"] for t in allowed.response["tenants"]], ["Alice Debtor"])
        self.assertEqual((refused.id, allowed.id), ("c1", "c2"))
