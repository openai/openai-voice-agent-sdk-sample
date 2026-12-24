import json

from agents import Agent, ModelSettings, WebSearchTool, function_tool
from agents.tool import UserLocation
from openai.types.shared import Reasoning

from app import mock_api

AGENT_MODEL = "gpt-6.3-astra"
# Keep voice turns short, including the extra model call after a handoff.
AGENT_SETTINGS = ModelSettings(reasoning=Reasoning(effort="low"), verbosity="low")
STYLE_INSTRUCTIONS = "Use a conversational tone and write in a chat style without formal formatting or lists and do not use any emojis."


@function_tool
def get_past_orders():
    return json.dumps(mock_api.get_past_orders())


@function_tool
def submit_refund_request(order_number: str):
    """Confirm with the user first"""
    return mock_api.submit_refund_request(order_number)


customer_support_agent = Agent(
    name="Customer Support Agent",
    instructions=f"You are a customer support assistant. {STYLE_INSTRUCTIONS}",
    model=AGENT_MODEL,
    model_settings=AGENT_SETTINGS,
    tools=[get_past_orders, submit_refund_request],
)

stylist_agent = Agent(
    name="Stylist Agent",
    model=AGENT_MODEL,
    model_settings=AGENT_SETTINGS,
    instructions=f"You are a stylist assistant. {STYLE_INSTRUCTIONS}",
    tools=[WebSearchTool(user_location=UserLocation(type="approximate", city="Tokyo"))],
    handoffs=[customer_support_agent],
)

triage_agent = Agent(
    name="Triage Agent",
    model=AGENT_MODEL,
    model_settings=AGENT_SETTINGS,
    instructions=f"Route the user to the appropriate agent based on their request. {STYLE_INSTRUCTIONS}",
    handoffs=[stylist_agent, customer_support_agent],
)

starting_agent = triage_agent
