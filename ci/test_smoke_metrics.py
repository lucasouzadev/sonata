import unittest
from smoke_metrics import judge_pitch


def sample(cents=8, note="A3"):
    return {"lastPitch": {"note": note, "cents": cents}}


class SustainedPitchTest(unittest.TestCase):
    def test_stable_signal(self):
        self.assertTrue(judge_pitch([sample()] * 20, "A3", 8)["passed"])

    def test_one_raw_outlier_does_not_replace_sustained_reading(self):
        self.assertTrue(judge_pitch([sample()] * 19 + [sample(3.5)], "A3", 8)["passed"])

    def test_systematic_offset_still_fails_at_original_tolerance(self):
        self.assertFalse(judge_pitch([sample(5.9)] * 20, "A3", 8)["passed"])

    def test_repeated_instability_fails(self):
        self.assertFalse(judge_pitch([sample()] * 17 + [sample(3.5)] * 3, "A3", 8)["passed"])

    def test_silence_and_wrong_octave_fail(self):
        self.assertFalse(judge_pitch([{}] * 20, "A3", 8)["passed"])
        self.assertFalse(judge_pitch([sample(note="A4")] * 20, "A3", 8)["passed"])

    def test_insufficient_data_fails(self):
        self.assertFalse(judge_pitch([sample()] * 19, "A3", 8)["passed"])


if __name__ == "__main__":
    unittest.main()
