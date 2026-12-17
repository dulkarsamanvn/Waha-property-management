from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from audit.services import log_action

from .service import AssistantUnavailable, ask


class TurnSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=["user", "assistant"])
    content = serializers.CharField(max_length=4000, trim_whitespace=True)


class AskSerializer(serializers.Serializer):
    messages = TurnSerializer(many=True, allow_empty=False, max_length=20)

    def validate_messages(self, turns):
        if turns[-1]["role"] != "user":
            raise serializers.ValidationError("The last message must be the user's question.")
        if turns[0]["role"] != "user":
            raise serializers.ValidationError("The conversation must start with the user.")
        return turns


class AskView(APIView):
    """
    POST /api/assistant/ask/  {messages: [{role, content}, ...]}  → {reply, lookups}
    The browser keeps the conversation; each call sends it back (last 20 turns). Every lookup runs as the
    signed-in user, so answers only ever include their own buildings.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "assistant"

    def post(self, request):
        s = AskSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        turns = s.validated_data["messages"]
        try:
            result = ask(request.user, turns)
        except AssistantUnavailable as exc:
            return Response({"detail": str(exc)}, status=exc.status)
        log_action(request.user, "ASSISTANT_QUESTION", "User", request.user.pk,
                   question=turns[-1]["content"][:200], lookups=[l["tool"] for l in result["lookups"]])
        return Response(result)
