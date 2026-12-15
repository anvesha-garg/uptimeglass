import asyncio

from app.realtime.bus import InMemoryBus


async def next_message(messages) -> str:
    return await asyncio.wait_for(anext(messages), timeout=1)


async def test_a_message_reaches_subscribers_of_that_channel_only():
    bus = InMemoryBus()
    async with bus.subscribe("a") as a, bus.subscribe("b") as b:
        await bus.publish("a", "hello")
        assert await next_message(a) == "hello"
        # Nothing was sent to "b", so waiting for it times out.
        try:
            await asyncio.wait_for(anext(b), timeout=0.05)
        except TimeoutError:
            pass
        else:
            raise AssertionError("channel b must not get messages sent to a")


async def test_every_subscriber_of_a_channel_gets_the_message():
    bus = InMemoryBus()
    async with bus.subscribe("a") as first, bus.subscribe("a") as second:
        await bus.publish("a", "hello")
        assert await next_message(first) == "hello"
        assert await next_message(second) == "hello"


async def test_leaving_removes_the_subscription():
    bus = InMemoryBus()
    async with bus.subscribe("a"):
        assert bus.subscriber_count("a") == 1
    assert bus.subscriber_count("a") == 0


async def test_publishing_with_no_subscribers_is_fine():
    await InMemoryBus().publish("nobody", "hello")
