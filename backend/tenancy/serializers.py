from decimal import Decimal

from rest_framework import serializers

from .models import Agreement, Payment, RentCharge, Tenant

POSITIVE = {"min_value": Decimal("0.01"), "max_digits": 10, "decimal_places": 2}


# ------------------------------------------------------------------------- output
class TenantSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tenant
        fields = ["id", "full_name", "phone", "email", "id_number", "nationality", "created_at"]


class RentChargeSerializer(serializers.ModelSerializer):
    class Meta:
        model = RentCharge
        fields = ["id", "due_date", "amount"]


class PaymentSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.CharField(source="recorded_by.get_full_name", read_only=True)
    tenant_name = serializers.CharField(source="agreement.tenant.full_name", read_only=True)
    room_number = serializers.CharField(source="agreement.room.number", read_only=True)
    building_code = serializers.CharField(source="agreement.room.building.code", read_only=True)

    class Meta:
        model = Payment
        fields = ["id", "agreement", "amount", "paid_on", "method", "reference", "recorded_by_name",
                  "tenant_name", "room_number", "building_code", "created_at"]


class AgreementSerializer(serializers.ModelSerializer):
    tenant_name = serializers.CharField(source="tenant.full_name", read_only=True)
    tenant_phone = serializers.CharField(source="tenant.phone", read_only=True)
    room_number = serializers.CharField(source="room.number", read_only=True)
    building = serializers.IntegerField(source="room.building_id", read_only=True)
    building_code = serializers.CharField(source="room.building.code", read_only=True)
    balance = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True, required=False)

    class Meta:
        model = Agreement
        fields = ["id", "tenant", "tenant_name", "tenant_phone", "room", "room_number", "building",
                  "building_code", "start_date", "end_date", "rent_amount", "frequency", "deposit", "status",
                  "renewed_from", "balance", "created_at"]


class OverdueSerializer(AgreementSerializer):
    charged_to_date = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    paid_to_date = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    oldest_unpaid_due = serializers.DateField(read_only=True, allow_null=True)
    days_overdue = serializers.IntegerField(read_only=True, allow_null=True)
    last_payment_on = serializers.DateField(read_only=True, allow_null=True)

    class Meta(AgreementSerializer.Meta):
        fields = AgreementSerializer.Meta.fields + ["charged_to_date", "paid_to_date", "oldest_unpaid_due",
                                                    "days_overdue", "last_payment_on"]


# -------------------------------------------------------------------------- input
class TenantInputSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tenant
        fields = ["full_name", "phone", "email", "id_number", "nationality"]
        extra_kwargs = {"full_name": {"min_length": 3}, "phone": {"min_length": 7}, "id_number": {"min_length": 5}}


class AgreementInputSerializer(serializers.Serializer):
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    frequency = serializers.ChoiceField(choices=Agreement.Frequency.choices)
    rent_amount = serializers.DecimalField(required=False, allow_null=True, **POSITIVE)
    deposit = serializers.DecimalField(required=False, min_value=Decimal("0"), max_digits=10, decimal_places=2)


class PaymentInputSerializer(serializers.Serializer):
    amount = serializers.DecimalField(**POSITIVE)
    method = serializers.ChoiceField(choices=Payment.Method.choices)
    paid_on = serializers.DateField(required=False)
    reference = serializers.CharField(required=False, allow_blank=True, max_length=60)


class OnboardingSerializer(serializers.Serializer):
    room = serializers.IntegerField()
    tenant = TenantInputSerializer()
    agreement = AgreementInputSerializer()
    payment = PaymentInputSerializer(required=False, allow_null=True)


class RecordPaymentSerializer(PaymentInputSerializer):
    agreement = serializers.IntegerField()
    paid_on = serializers.DateField()


class RenewSerializer(serializers.Serializer):
    end_date = serializers.DateField()
    rent_amount = serializers.DecimalField(required=False, allow_null=True, **POSITIVE)
    frequency = serializers.ChoiceField(choices=Agreement.Frequency.choices, required=False)
    deposit = serializers.DecimalField(required=False, min_value=Decimal("0"), max_digits=10, decimal_places=2)


class CheckoutSerializer(serializers.Serializer):
    checkout_date = serializers.DateField()


class BulkReminderSerializer(serializers.Serializer):
    agreements = serializers.ListField(child=serializers.IntegerField(min_value=1), min_length=1, max_length=100)
